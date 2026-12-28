import { useState, type FormEvent } from 'react'
import { openSession } from '../telemetry/client'

const ERRORS = {
  wrong: '接続コードが違います。PC の画面に表示されたコードを確認してください。',
  limited: '間違いが続いたため、1 分ほど待ってからもう一度試してください。',
  unreachable: 'PC に接続できません。PC でプログラムが動いているか確認してください。',
}

export function ConnectCode(p: { onConnected: () => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const result = await openSession(code.trim())
    setBusy(false)
    if (result === 'ok') p.onConnected()
    else setError(ERRORS[result])
  }

  return (
    <form className="panel dialog" onSubmit={submit}>
      <h2>PC と接続</h2>
      <p>PC の画面に表示されている接続コードを入力してください。</p>
      <label>
        接続コード
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={16}
        />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary" disabled={busy || !code.trim()}>
        接続
      </button>
    </form>
  )
}
