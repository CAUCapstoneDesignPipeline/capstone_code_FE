// @ts-check
// 가짜 서버의 zip 만들기. 압축하지 않고(store) 이름은 UTF-8로 적는다. 내보내기(GET /account/export) 응답에 쓴다.

/** @type {Uint32Array} */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

/** @param {Buffer} data */
function crc32(data) {
  let c = 0xffffffff
  for (const byte of data) c = /** @type {number} */ (CRC_TABLE[(c ^ byte) & 0xff]) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/**
 * @param {{ path: string, data: string }[]} entries path는 '/'로 구분하고 맨 앞에 '/'가 없다
 * @returns {Buffer}
 */
export function buildZip(entries) {
  /** @type {Buffer[]} */
  const locals = []
  /** @type {Buffer[]} */
  const centrals = []
  let offset = 0
  for (const { path, data } of entries) {
    const name = Buffer.from(path, 'utf8')
    const body = Buffer.from(data, 'utf8')
    const crc = crc32(body)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // 필요한 버전
    local.writeUInt16LE(0x0800, 6) // 이름이 UTF-8
    local.writeUInt16LE(0, 8) // 압축 없음
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(body.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, body)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(body.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += local.length + name.length + body.length
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...centrals, end])
}

/**
 * 테스트에서 내용을 확인하려고 만든 zip 읽기 (이 파일의 buildZip이 만든 것만 읽는다)
 * @param {Buffer} zip
 * @returns {{ path: string, data: string }[]}
 */
export function readZip(zip) {
  const count = zip.readUInt16LE(zip.length - 22 + 10)
  let at = zip.readUInt32LE(zip.length - 22 + 16)
  /** @type {{ path: string, data: string }[]} */
  const out = []
  for (let i = 0; i < count; i++) {
    const size = zip.readUInt32LE(at + 24)
    const nameLen = zip.readUInt16LE(at + 28)
    const local = zip.readUInt32LE(at + 42)
    const path = zip.subarray(at + 46, at + 46 + nameLen).toString('utf8')
    const start = local + 30 + zip.readUInt16LE(local + 26)
    out.push({ path, data: zip.subarray(start, start + size).toString('utf8') })
    at += 46 + nameLen
  }
  return out
}
