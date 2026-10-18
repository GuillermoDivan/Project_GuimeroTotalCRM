// CRM-054: closed selection contract only. No process, network, database or fixture effects.
// A selection is NOT an admission capability. Keep the runtime held until the complete
// listener -> boundary -> resource/capture/cleanup path has independent evidence.
export const businessApiEntries = Object.freeze([
  Object.freeze({ id: 'BA01', className: 'com.Guimero.GestionTotal.BusinessApiMySqlIT', method: 'publicRegistrationRequiresCapturedConfirmation' }),
  Object.freeze({ id: 'BA02', className: 'com.Guimero.GestionTotal.BusinessApiMySqlIT', method: 'adminCreationRemainsPendingUserUntilConfirmation' }),
  Object.freeze({ id: 'BA03', className: 'com.Guimero.GestionTotal.BusinessApiMySqlIT', method: 'relatedCrudPreservesGlobalVisibilityRolesAndRows' }),
]);

function reject(code) { throw Object.assign(new Error(code), { code }); }

export function parseBusinessManifest(text) {
  if (typeof text !== 'string') reject('BUSINESS_MANIFEST_INVALID');
  let manifest;
  try {
    // Native JSON validates the entire grammar first, but its resulting object alone
    // cannot prove key uniqueness. Walk the ORIGINAL text before using that object.
    manifest = JSON.parse(text);
    let offset = 0;
    const whitespace = () => { while (offset < text.length && ' \t\r\n'.includes(text[offset])) offset++; };
    const string = () => {
      const start = offset++;
      while (offset < text.length) {
        const character = text[offset++];
        if (character === '\\') offset++; // An escaped quote/backslash cannot terminate this token.
        else if (character === '"') return JSON.parse(text.slice(start, offset));
      }
      reject('BUSINESS_MANIFEST_INVALID');
    };
    const value = () => {
      whitespace();
      if (text[offset] === '"') { string(); return; }
      if (text[offset] === '{') {
        const keys = new Set(); offset++; whitespace();
        if (text[offset] === '}') { offset++; return; }
        for (;;) {
          whitespace(); const key = string(); // Decode escapes: "id" and "\\u0069d" are the same key.
          if (keys.has(key)) reject('BUSINESS_DUPLICATE_KEY');
          keys.add(key); whitespace(); offset++; // Colon, already validated by JSON.parse.
          value(); whitespace();
          if (text[offset++] === '}') return; // Otherwise consume the validated comma.
        }
      }
      if (text[offset] === '[') {
        offset++; whitespace();
        if (text[offset] === ']') { offset++; return; }
        for (;;) { value(); whitespace(); if (text[offset++] === ']') return; }
      }
      // Number/true/false/null: their syntax was validated above. No string/key regex.
      while (offset < text.length && !',]} \t\r\n'.includes(text[offset])) offset++;
    };
    value(); whitespace();
    if (offset !== text.length) reject('BUSINESS_MANIFEST_INVALID');
  } catch (error) {
    if (error.code === 'BUSINESS_DUPLICATE_KEY') throw error;
    reject('BUSINESS_MANIFEST_INVALID'); // Never attach parser messages or original input.
  }
  return validateBusinessManifest(manifest);
}

export function validateBusinessManifest(manifest) {
  if (!manifest || Array.isArray(manifest) || typeof manifest !== 'object'
      || Object.keys(manifest).sort().join(',') !== 'business-api,schema' || manifest.schema !== 1)
    reject('BUSINESS_MANIFEST_INVALID');
  const rows = manifest['business-api'];
  if (!Array.isArray(rows) || rows.length !== businessApiEntries.length) reject('BUSINESS_SELECTION_CHANGED');
  for (const [i, row] of rows.entries()) {
    const expected = businessApiEntries[i];
    if (!row || Array.isArray(row) || typeof row !== 'object'
        || Object.keys(row).sort().join(',') !== 'className,id,method'
        || Object.keys(expected).some(key => row[key] !== expected[key])) reject('BUSINESS_SELECTION_CHANGED');
  }
  return businessApiEntries;
}

export function requireBusinessApiRuntime() {
  // Deliberate unconditional hold: no env/profile/CLI boolean can manufacture a capability.
  // Do not route this command through the legacy mysql-it, privacy or ALL runners.
  reject('BUSINESS_RUNTIME_NOT_READY');
}
