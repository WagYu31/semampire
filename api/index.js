import { handleApiRequest } from '../server/index.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req, res) {
  // Restore original rewritten path (/api/... or /uploads/...) while preserving all query params
  const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const vpath = parsed.searchParams.get('__vpath');
  if (vpath) {
    parsed.searchParams.delete('__vpath');
    const qs = parsed.searchParams.toString();
    req.url = qs ? `${vpath}?${qs}` : vpath;
  }
  return handleApiRequest(req, res);
}
