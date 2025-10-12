/**
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @returns
 */
export function linePost(req, res) {
  const originalBody = req.body
  console.log({ originalBody })
  res.send('success')
}
