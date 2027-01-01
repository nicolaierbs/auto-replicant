// The list of all devices of the account, as the game server gives it without replicant_code: put together from what a stand-in answers for each replicant
export const withWhole = get => async p => {
  if (!p.startsWith('/devices?') || p.includes('replicant_code=')) return get(p); const out = [];
  for (const { replicant_code } of (await get('/accounts/me')).replicants) out.push(...((await get(p + '&replicant_code=' + replicant_code)).devices || []).map(d => ({ ...d, replicant_code })));
  return { devices: out, next_cursor: null };
};
