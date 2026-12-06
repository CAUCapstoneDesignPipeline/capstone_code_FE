// @ts-check
// 가짜 서버의 오류 응답. server.mjs와 fake*.mjs가 함께 쓴다.

export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(status, code, message, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

/** @param {string} field @param {string} reason @param {string} message */
export const invalid = (field, reason, message) =>
  new HttpError(400, 'VALIDATION_FAILED', message, { fields: [{ field, reason }] })

export const notFound = () => new HttpError(404, 'NOT_FOUND', '찾을 수 없습니다.')
