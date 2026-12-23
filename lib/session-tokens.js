'use strict';
/* Il token con cui una sessione si fa riconoscere dal server degli strumenti
 * (docs/plans/110). Il token vive solo nell'ambiente della sessione; in tmux
 * c'è il suo hash, quindi `tmux show-options` non basta per usarlo. */
const crypto = require('crypto');

const TOKEN_BYTES = 32;
/* La variabile che porta il token: lib/tmux.js la tiene fuori dagli argomenti. */
const TOKEN_ENV = 'PIZZAMANAGER_MCP_TOKEN';

const createToken = () => crypto.randomBytes(TOKEN_BYTES).toString('base64url');
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function sameHash(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** La sessione viva con quel token, o null. Una figlia non vale mai: un solo livello. */
function findByToken(sessions, token) {
  if (!token) return null;
  const hash = hashToken(token);
  return sessions.find((s) => !s.parent && sameHash(s.mcpHash, hash)) || null;
}

module.exports = { TOKEN_ENV, createToken, hashToken, findByToken };
