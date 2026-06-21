export function buildShareLink(roomCode: string): string {
  // Always build from the clean origin + path (never include an existing hash/query).
  const base = window.location.origin + window.location.pathname + window.location.search;
  // Format: #c=<CODE>
  // The encryption key is derived from the code, so the link only needs the code.
  return `${base}#c=${roomCode}`;
}

export interface ParsedShareLink {
  roomCode: string;
}

// Parse a share link from the full hash. Supports several formats for safety:
//   #c=CODE              (current format — single code)
//   #r=CODE&k=KEY        (older format — code + key; we keep just the code)
//   #receive/CODE/...    (oldest format)
export function parseShareHash(rawHash: string): ParsedShareLink | null {
  if (!rawHash) return null;
  const hash = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;

  // Everything after the first '?' if present, else the whole string.
  const queryPart = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : hash;

  if (queryPart.includes('=')) {
    const params = new Map<string, string>();
    for (const pair of queryPart.split('&')) {
      const eq = pair.indexOf('=');
      if (eq > -1) params.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    // New single-code format.
    const c = params.get('c');
    if (c) return { roomCode: safeDecode(c).toUpperCase() };
    // Backwards-compat: old code+key links — we only need the code.
    const r = params.get('r');
    if (r) return { roomCode: safeDecode(r).toUpperCase() };
  }

  // Oldest path-style format: receive/CODE/...
  const parts = hash.replace(/^\//, '').split('/');
  if (parts[0] === 'receive' && parts[1]) {
    return { roomCode: safeDecode(parts[1]).toUpperCase() };
  }

  return null;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
