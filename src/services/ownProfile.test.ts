import { describe, it, expect, vi } from 'vitest';
import { loadOwnProfile } from './ownProfile';

function fakeClient(lookup: { data: any; error: any }, rpcResult?: { data: any; error: any }) {
  const rpc = vi.fn().mockResolvedValue(rpcResult ?? { data: null, error: null });
  const query = { select: () => query, eq: () => query, maybeSingle: async () => lookup };
  return { client: { from: () => query, rpc } as any, rpc };
}

describe('loadOwnProfile', () => {
  it('returns the existing profile without recreating it', async () => {
    const { client, rpc } = fakeClient({ data: { id: 'u1', role: 'treasurer' }, error: null });
    expect(await loadOwnProfile(client, 'u1')).toEqual({ id: 'u1', role: 'treasurer' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('recreates a missing profile for a login that still exists', async () => {
    const { client, rpc } = fakeClient(
      { data: null, error: null },
      { data: { id: 'u1', role: 'member' }, error: null }
    );
    expect(await loadOwnProfile(client, 'u1')).toEqual({ id: 'u1', role: 'member' });
    expect(rpc).toHaveBeenCalledWith('ensure_my_profile');
  });

  it('returns null when the profile cannot be recreated', async () => {
    const { client } = fakeClient(
      { data: null, error: null },
      { data: null, error: { message: 'function missing' } }
    );
    expect(await loadOwnProfile(client, 'u1')).toBeNull();
  });

  it('does not treat a failed lookup as a missing profile', async () => {
    const { client, rpc } = fakeClient({ data: null, error: { message: 'network' } });
    await expect(loadOwnProfile(client, 'u1')).rejects.toThrow('network');
    expect(rpc).not.toHaveBeenCalled();
  });
});
