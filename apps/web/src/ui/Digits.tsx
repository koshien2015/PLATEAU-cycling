/** 数字の幅をそろえて、値が変わっても横に揺れないようにする */
export function Digits({ text }: { text: string }) {
  return (
    <span className="digits">
      {[...text].map((c, i) => (/\d/.test(c) ? <i key={i}>{c}</i> : c))}
    </span>
  )
}
