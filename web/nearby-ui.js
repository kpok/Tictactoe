import { createNearbyMatch } from './nearby-match.js';

const polish = {
  title: 'Graj w pobliżu', host: 'Utwórz grę', guest: 'Znajdź grę', stop: 'Zakończ',
  waiting: 'Czekam na drugi telefon…', choose: 'Wybierz grę', verify: 'Czy oba telefony pokazują ten sam kod?',
  yes: 'Kod się zgadza', no: 'Odrzuć', lost: 'Połączenie zakończone. Możesz rozpocząć ponownie.',
  error: 'Nie udało się połączyć. Sprawdź uprawnienia oraz Bluetooth i Wi-Fi.',
  turn: 'Ruch gracza', winner: 'Wygrywa', draw: 'Remis', restart: 'Nowa runda', cell: 'Pole',
};
const english = {
  title: 'Play nearby', host: 'Host a game', guest: 'Find a game', stop: 'Leave',
  waiting: 'Waiting for another phone…', choose: 'Choose a game', verify: 'Do both phones show the same code?',
  yes: 'Codes match', no: 'Reject', lost: 'Connection ended. You can start again.',
  error: 'Could not connect. Check permissions, Bluetooth and Wi-Fi.',
  turn: 'Player turn', winner: 'Winner', draw: 'Draw', restart: 'New round', cell: 'Square',
};

export function installNearby(capacitor) {
  const plugin = capacitor?.isNativePlatform?.() && capacitor.Plugins?.ThreefoldNearby;
  if (!plugin) return;

  const byId = id => document.getElementById(id);
  const open = byId('nearby-open');
  const dialog = byId('nearby-dialog');
  const $ = name => byId('nearby-' + name);
  const copy = () => document.documentElement.lang === 'pl' ? polish : english;
  const text = key => copy()[key];
  const endpoints = new Map();
  let role, match, endpoint, verification, connected, busy, status;
  let epoch = 0;

  const button = (label, handler) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'text-button';
    element.textContent = label;
    element.addEventListener('click', handler);
    return element;
  };

  function render() {
    for (const key of ['title', 'host', 'guest', 'stop', 'yes', 'no', 'restart']) {
      $(key).textContent = text(key);
    }
    $('host').disabled = $('guest').disabled = Boolean(role);
    $('status').textContent = status ? text(status) : '';
    $('devices').replaceChildren(...Array.from(endpoints.entries(), ([id, number]) => {
      const choice = button('Threefold ' + number, () => connect(id));
      choice.disabled = Boolean(endpoint);
      return choice;
    }));
    $('verification').hidden = !verification;
    $('code').textContent = verification ? text('verify') + ' ' + verification.code : '';
    const state = match?.state();
    const game = state?.game;
    $('board').hidden = !connected || !state?.ready;
    $('restart').hidden = !(connected && role === 'host' && (game?.winner || game?.draw));
    if ($('board').hidden) return;
    $('status').textContent = game.winner ? text('winner') + ' ' + game.winner :
      game.draw ? text('draw') : text('turn') + ' ' + game.turn + ' · ' + state.seat;
    const cells = $('board').children;
    for (let i = 0; i < 9; i++) {
      cells[i].textContent = game.board[i] ?? '';
      cells[i].setAttribute('aria-label', text('cell') + ' ' + (i + 1) + (game.board[i] ? ' ' + game.board[i] : ''));
      cells[i].disabled = busy || game.turn !== state.seat || Boolean(game.board[i] || game.winner || game.draw);
    }
  }

  async function stop(reason) {
    epoch++;
    role = match = endpoint = verification = null;
    connected = busy = false;
    status = reason;
    endpoints.clear();
    render();
    try { await plugin.stop(); } catch { /* Native cleanup is best effort. */ }
  }

  async function start(nextRole) {
    if (role) return;
    const current = ++epoch;
    role = nextRole;
    match = createNearbyMatch(role);
    status = role === 'host' ? 'waiting' : 'choose';
    render();
    try { await plugin.start({ role }); }
    catch { if (current === epoch) await stop('error'); }
  }

  async function connect(id) {
    if (endpoint || !endpoints.has(id)) return;
    const current = epoch;
    endpoint = id;
    render();
    try { await plugin.connect({ endpointId: id }); }
    catch { if (current === epoch) await stop('error'); }
  }

  async function verify(accept) {
    if (!verification) return;
    const current = epoch;
    const id = verification.endpointId;
    verification = null;
    render();
    try {
      await plugin.verify({ endpointId: id, accept });
      if (!accept && current === epoch) await stop('lost');
    } catch { if (current === epoch) await stop('error'); }
  }

  async function send(data) {
    if (!data || !connected) return;
    const current = epoch;
    try { await plugin.send({ data }); }
    catch { if (current === epoch) await stop('error'); }
  }

  function move(index) {
    const data = match?.move(index);
    if (!data) return;
    busy = role === 'guest';
    render();
    void send(data);
  }

  const listeners = {
    found: ({ endpointId }) => {
      if (role !== 'guest' || endpoints.size >= 20 || endpoints.has(endpointId)) return;
      endpoints.set(endpointId, Math.max(0, ...endpoints.values()) + 1);
      render();
    },
    lost: ({ endpointId }) => {
      endpoints.delete(endpointId);
      render();
    },
    verify: packet => {
      if (!role || (endpoint && endpoint !== packet.endpointId)) return;
      endpoint = packet.endpointId;
      verification = packet;
      render();
    },
    connected: ({ endpointId }) => {
      if (!role || endpointId !== endpoint) return;
      connected = true;
      endpoints.clear();
      render();
      void send(role === 'host' ? match.initialMessage() : 'threefold-ready-v1');
    },
    disconnected: ({ endpointId }) => {
      if (role && endpointId === endpoint) void stop('lost');
    },
    message: ({ endpointId, data }) => {
      if (!connected || endpointId !== endpoint || !match) return;
      if (role === 'host' && data === 'threefold-ready-v1') {
        void send(match.initialMessage());
        return;
      }
      const revision = match.state().revision;
      const reply = match.receive(data);
      if (match.state().revision !== revision) busy = false;
      render();
      void send(reply);
    },
  };

  $('board').append(...Array.from({ length: 9 }, (_, index) => {
    const cell = button('', () => move(index));
    cell.className = 'square';
    return cell;
  }));
  $('host').onclick = () => start('host');
  $('guest').onclick = () => start('guest');
  $('yes').onclick = () => verify(true);
  $('no').onclick = () => verify(false);
  $('stop').onclick = () => dialog.close();
  $('restart').onclick = () => send(match?.restart()).then(render);
  dialog.addEventListener('close', () => { void stop(); });
  open.onclick = () => { render(); if (!dialog.open) dialog.showModal(); };
  const setOpenLabel = () => { open.textContent = text('title'); };
  setOpenLabel();
  new MutationObserver(setOpenLabel).observe(document.documentElement, { attributeFilter: ['lang'] });
  Promise.all(Object.entries(listeners).map(([name, callback]) => plugin.addListener(name, callback)))
    .then(() => { open.hidden = false; })
    .catch(() => { open.hidden = true; });
}
