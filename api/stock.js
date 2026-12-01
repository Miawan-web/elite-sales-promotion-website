'use strict';
const { remainingStock, cors } = require('./_lib/shared');
const { getSupabase } = require('./_lib/clients');

// Public, read-only: how many of each hamper are left. Used by the order page.
module.exports = async (req, res) => {
  if (cors(req, res)) return;
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
  if (req.method !== 'GET') return send(405, { error: 'Method not allowed' });
  try {
    const { data, error } = await getSupabase().rpc('reserved_stock');
    if (error) throw error;
    send(200, remainingStock(data));
  } catch (e) {
    console.error('stock failed', e);
    send(500, { error: 'Stock is unavailable right now.' });
  }
};
