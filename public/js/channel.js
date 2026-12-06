const APP_ID = 'cgoldstein27-maker/ColbyG_KobsClub';

export function isHosted() {
  return location.hostname.endsWith('github.io');
}

export function projectBase() {
  let path = location.pathname;
  path = path.replace(/index\.html$/, '');
  path = path.replace(/phone\/?$/, '');
  if (!path.endsWith('/')) path += '/';
  return path;
}

export function roomCode() {
  const fromUrl = new URLSearchParams(location.search).get('room');
  if (fromUrl) return fromUrl.toUpperCase();
  let stored = sessionStorage.getItem('lumen-room');
  if (!stored) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    stored = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    sessionStorage.setItem('lumen-room', stored);
  }
  return stored;
}

export function hostedPhoneUrl(room) {
  return `${location.origin}${projectBase()}phone/?room=${encodeURIComponent(room)}`;
}

export async function joinHostedRoom(room) {
  const { joinRoom } = await import('https://esm.run/trystero@0.27.0');
  const live = joinRoom({ appId: APP_ID, identity: 'none' }, room);
  const action = live.makeAction('link');
  const peers = new Set();
  return {
    send(message) {
      action.send(message).catch(() => {});
    },
    onMessage(handler) {
      action.onMessage((data) => {
        if (!data || typeof data !== 'object') return;
        handler(data);
      });
    },
    onPeer(handler) {
      live.onPeerJoin(({ peerId }) => {
        peers.add(peerId);
        handler({ online: peers.size > 0 });
      });
      live.onPeerLeave(({ peerId }) => {
        peers.delete(peerId);
        handler({ online: peers.size > 0 });
      });
    },
  };
}
