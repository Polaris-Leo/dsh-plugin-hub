export class Notice extends Error {}
export function check(ok, message = '市场清单无效，请检查仓库内容。') {
  if (!ok) throw new Notice(message)
}
