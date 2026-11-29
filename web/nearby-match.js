import { newGame, other, play } from './engine.js';

export const NEARBY_PROTOCOL_VERSION = 1;
export const NEARBY_MAX_MESSAGE_BYTES = 512;

const encoder = new TextEncoder();
const isMove = index => Number.isInteger(index) && index >= 0 && index < 9;

function encode(payload) {
  const message = JSON.stringify({ version: NEARBY_PROTOCOL_VERSION, ...payload });
  if (encoder.encode(message).byteLength > NEARBY_MAX_MESSAGE_BYTES) {
    throw new Error('Nearby message exceeds the protocol limit');
  }
  return message;
}

function decode(message) {
  if (typeof message !== 'string' || message.length > NEARBY_MAX_MESSAGE_BYTES ||
      encoder.encode(message).byteLength > NEARBY_MAX_MESSAGE_BYTES) return null;
  try {
    const value = JSON.parse(message);
    return value?.version === NEARBY_PROTOCOL_VERSION ? value : null;
  } catch {
    return null;
  }
}

/** The host owns revisions. Guests replay bounded move lists using the same rules. */
export function createNearbyMatch(role) {
  if (role !== 'host' && role !== 'guest') throw new Error('Invalid nearby role');
  const seat = role === 'host' ? 'O' : 'X';
  let revision = 0;
  let round = 0;
  let moves = [];
  let game = newGame();
  let ready = role === 'host';

  const state = () => structuredClone({ seat, ready, revision, round, game });
  const snapshot = () => encode({ type: 'state', revision, round, moves });

  function applyMove(player, index) {
    if (!isMove(index) || game.turn !== player || game.board[index] !== null ||
        game.winner || game.draw) return null;
    game = play(game, index);
    moves.push(index);
    revision++;
    return snapshot();
  }

  function receive(message) {
    const packet = decode(message);
    if (!packet) return null;
    if (role === 'host') {
      if (packet.type !== 'move') return null;
      if (packet.revision !== revision) return snapshot();
      return applyMove('X', packet.index) ?? snapshot();
    }
    if (packet.type !== 'state' || !Number.isSafeInteger(packet.revision) ||
        !Number.isSafeInteger(packet.round) || packet.round < round ||
        packet.revision < revision || packet.revision < packet.round ||
        !Array.isArray(packet.moves) || packet.moves.length > 100 ||
        packet.revision - packet.round < packet.moves.length ||
        !packet.moves.every(isMove)) return null;
    if (ready && (packet.revision <= revision ||
        (packet.round === round && (packet.moves.length <= moves.length ||
          moves.some((index, i) => packet.moves[i] !== index))))) return null;
    try {
      const next = packet.moves.reduce(play, newGame(packet.round % 2 === 0 ? 'O' : 'X'));
      game = next;
      revision = packet.revision;
      round = packet.round;
      moves = packet.moves;
      ready = true;
    } catch {
      return null;
    }
    return null;
  }

  function move(index) {
    if (!ready || game.turn !== seat || !isMove(index) || game.board[index] !== null ||
        game.winner || game.draw) return null;
    if (role === 'host') return applyMove(seat, index);
    return encode({ type: 'move', revision, index });
  }

  function restart() {
    if (role !== 'host' || (!game.winner && !game.draw)) return null;
    game = newGame(other(game.starter));
    moves = [];
    round++;
    revision++;
    return snapshot();
  }

  return { state, move, receive, restart, initialMessage: () => role === 'host' ? snapshot() : null };
}
