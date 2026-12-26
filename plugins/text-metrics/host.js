export function activate() {
  return (method, { text }) => {
    if (method !== 'run' || typeof text !== 'string') throw Error('Invalid call')
    let characters = 0,
      nonWhitespace = 0
    for (const c of text) {
      characters++
      if (!/\s/u.test(c)) nonWhitespace++
    }
    return {
      characters,
      nonWhitespace,
      lines: text ? text.split(/\r\n?|\n/).length : 0,
      bytes: Buffer.byteLength(text),
    }
  }
}
