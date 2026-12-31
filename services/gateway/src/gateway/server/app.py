from __future__ import annotations

import asyncio
import contextlib
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

import anyio
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from ..protocol.telemetry import Aggregator
from ..sensors.base import SensorSource
from ..sensors.mock import MockScenario, MockSource
from ..storage.rides import Meters, RecoveryPart, RideId, RidePart, RideStore
from .security import COOKIE, SESSION_S, Sessions, TooManyAttempts

TELEMETRY_INTERVAL_S = 0.25
MAX_CLIENTS = 4
WS_UNAUTHORIZED = 4401
WS_BUSY = 4429


class SessionRequest(BaseModel):
    code: str = Field(max_length=64)


def create_app(
    source: SensorSource, *, code: str, origins: set[str], static_dir: Path | None, store: RideStore | None = None
) -> FastAPI:
    aggregator = Aggregator(source)
    sessions = Sessions(code)
    clients = 0

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        task = asyncio.create_task(source.run(aggregator.on_reading))
        yield
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    # DNS リバインディング対策：自分のアドレス以外の Host を受け付けない
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=[urlsplit(o).hostname for o in origins])

    def check_origin(request: Request) -> None:
        if request.headers.get("origin") not in origins:
            raise HTTPException(403)

    def check_session(request: Request) -> None:
        if not sessions.valid(request.cookies.get(COOKIE)):
            raise HTTPException(401)

    def mock_source() -> MockSource:
        if source.mode != "mock" or not isinstance(source, MockSource):
            raise HTTPException(404)
        return source

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok", "mode": source.mode}

    @app.post("/api/session", status_code=204, dependencies=[Depends(check_origin)])
    async def open_session(body: SessionRequest, response: Response) -> None:
        try:
            token = sessions.open(body.code)
        except TooManyAttempts:
            raise HTTPException(429) from None
        if token is None:
            raise HTTPException(401)
        response.set_cookie(COOKIE, token, max_age=SESSION_S, httponly=True, samesite="strict")

    @app.get("/api/mock", dependencies=[Depends(check_session)])
    async def get_mock(mock: MockSource = Depends(mock_source)) -> MockScenario:
        return mock.scenario

    @app.put("/api/mock", dependencies=[Depends(check_origin), Depends(check_session)])
    async def put_mock(scenario: MockScenario, mock: MockSource = Depends(mock_source)) -> MockScenario:
        mock.scenario = scenario
        return scenario

    def rides_store() -> RideStore:
        if store is None:
            raise HTTPException(404)
        return store

    # 読み書きはファイルを待つので、async にせず別スレッドで動かす
    @app.put("/api/rides/{ride_id}", status_code=204, dependencies=[Depends(check_origin), Depends(check_session)])
    def save_ride(ride_id: RideId, part: RidePart, rides: RideStore = Depends(rides_store)) -> None:
        rides.save(ride_id, source.mode, part)

    @app.get("/api/rides", dependencies=[Depends(check_session)])
    def list_rides(rides: RideStore = Depends(rides_store)) -> list[dict]:
        return rides.rides()

    @app.get("/api/rides/{ride_id}", dependencies=[Depends(check_session)])
    def get_ride(ride_id: RideId, rides: RideStore = Depends(rides_store)) -> dict:
        ride = rides.ride(ride_id)
        if ride is None:
            raise HTTPException(404)
        return ride

    @app.put(
        "/api/rides/{ride_id}/recovery", status_code=204, dependencies=[Depends(check_origin), Depends(check_session)]
    )
    def save_recovery(ride_id: RideId, part: RecoveryPart, rides: RideStore = Depends(rides_store)) -> None:
        if not rides.save_recovery(ride_id, part):
            raise HTTPException(404)

    @app.get("/api/insights", dependencies=[Depends(check_session)])
    def list_insights(rides: RideStore = Depends(rides_store)) -> list[dict]:
        return rides.insights()

    @app.get("/api/sections", dependencies=[Depends(check_session)])
    def list_sections(
        routeId: str, routeVersion: int, speedModel: int, mode: Literal["mock", "ble"],
        cuts: Annotated[list[Meters], Query(min_length=1, max_length=50)], rides: RideStore = Depends(rides_store),
    ) -> list[dict]:
        if any(b <= a for a, b in zip([0, *cuts], cuts)):
            raise HTTPException(422)
        return rides.sections(routeId, routeVersion, speedModel, mode, cuts)

    @app.delete("/api/rides/{ride_id}", status_code=204, dependencies=[Depends(check_origin), Depends(check_session)])
    def delete_ride(ride_id: RideId, rides: RideStore = Depends(rides_store)) -> None:
        if not rides.delete(ride_id):
            raise HTTPException(404)

    @app.websocket("/ws/telemetry")
    async def telemetry(ws: WebSocket) -> None:
        nonlocal clients
        if ws.headers.get("origin") not in origins:
            await ws.close()  # accept 前なので接続自体を拒否する
            return
        await ws.accept()
        # ブラウザが理由を読めるよう、accept してから専用コードで閉じる
        if not sessions.valid(ws.cookies.get(COOKIE)):
            await ws.close(WS_UNAUTHORIZED)
            return
        if clients >= MAX_CLIENTS:
            await ws.close(WS_BUSY)
            return
        clients += 1

        async def send() -> None:
            # 切断と送信が重なったときの失敗は、wait_for_close 側で終了を扱う
            with contextlib.suppress(WebSocketDisconnect, RuntimeError):
                while True:
                    await ws.send_json(aggregator.snapshot())
                    await anyio.sleep(TELEMETRY_INTERVAL_S)

        async def wait_for_close() -> None:
            while (await ws.receive())["type"] != "websocket.disconnect":
                pass  # クライアントからの内容は使わない

        try:
            async with anyio.create_task_group() as tasks:
                tasks.start_soon(send)
                await wait_for_close()
                tasks.cancel_scope.cancel()
        finally:
            clients -= 1

    if static_dir is not None:
        app.mount("/", StaticFiles(directory=static_dir, html=True))
    return app
