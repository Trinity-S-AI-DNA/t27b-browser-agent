#!/usr/bin/env node
/**
 * browser-api.mjs -- thin HTTP server exposing the browser-controller
 * functions as REST endpoints for the Mini App's Browser tab.
 *
 * It adds NO logic: every threshold is the spec's own compiled answer.
 * The routes map 1:1 to the controller's exports:
 *
 *   POST /open-read  { url, screenshot?, viewport? }  -> runOpenRead()
 *   POST /click      { url, screenshot?, settleMs? }  -> runPlaceClick()
 *   GET  /health                                      -> 200
 *
 * Port: 3010 (internal, Caddy proxies /browser-api/* -> here).
 */
import http from 'node:http';
import { runOpenRead, runPlaceClick } from './services/browser-controller/controller.mjs';
import { findChromeBin } from './services/browser-controller/chrome-bin.mjs';

const PORT = parseInt(process.env.PORT || '3010', 10);
const CHROME_BIN = process.env.CHROME_BIN || findChromeBin();

const server = http.createServer(async (req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }
  if (req.url === '/health' || req.url === '/browser-api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
    return res.end(JSON.stringify({ ok: true, chromeBin: CHROME_BIN || 'not found' }));
  }
  if (req.method !== 'POST') {
    res.writeHead(405, cors);
    return res.end(JSON.stringify({ error: 'POST only' }));
  }
  let body = '';
  req.on('data', c => body += c);
  req.on('end', async () => {
    try {
      const params = JSON.parse(body || '{}');
      params.chromeBin = CHROME_BIN;
      let result;
      if (req.url === '/open-read' || req.url === '/browser-api/open-read') result = await runOpenRead(params);
      else if (req.url === '/click' || req.url === '/browser-api/click') result = await runPlaceClick(params);
      else {
        res.writeHead(404, { 'Content-Type': 'application/json', ...cors });
        return res.end(JSON.stringify({ error: 'unknown route' }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify(result));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json', ...cors });
      res.end(JSON.stringify({ error: e.message }));
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[browser-api] listening on 127.0.0.1:${PORT}`);
});
