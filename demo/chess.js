import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { Jevers } from '../index.js';

try { process.loadEnvFile(); } catch {}

// node demo/chess.js [model …] [--input text|image|both] [--port 9222] [--browser <path to a Chromium-based browser>]
const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        input: { type: 'string', default: 'text' },
        port: { type: 'string', default: '9222' },
        browser: { type: 'string', default: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' },
    },
});
const models = positionals.length ? positionals : ['d1Ultra', 'jev'];
if (!['text', 'image', 'both'].includes(values.input)) throw new Error(`--input must be text, image or both, got "${values.input}"`);
const withText = values.input !== 'image';
const withImage = values.input !== 'text';
const POLL_MS = 250;
const BOARD_IMAGE_PX = 768;
const PAGE = 'https://www.chess.com/play/computer';
const targetsUrl = `http://127.0.0.1:${values.port}/json`;

Jevers.new().chain(...models);   // fail on unknown models or missing keys before opening a browser

const findPage = async () => {
    const targets = await (await fetch(targetsUrl)).json();
    return targets.find(t => t.type === 'page' && t.url.includes('chess.com'));
};

async function openPage() {
    const running = await findPage().catch(() => null);
    if (running) return running;
    spawn(values.browser, [
        `--remote-debugging-port=${values.port}`,
        `--user-data-dir=${join(tmpdir(), 'jevers-chess')}`,
        '--no-first-run',
        PAGE,
    ], { detached: true, stdio: 'ignore' }).unref();
    for (let attempt = 0; attempt < 40; attempt++) {
        await sleep(POLL_MS);
        const page = await findPage().catch(() => null);
        if (page) return page;
    }
    throw new Error(`No chess.com tab on ${targetsUrl}`);
}

/** Minimal Chrome DevTools Protocol client: send(method, params) resolves with the result. */
async function connect(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
        socket.addEventListener('open', resolve, { once: true });
        socket.addEventListener('error', () => reject(new Error(`Cannot connect to ${url}`)), { once: true });
    });
    socket.addEventListener('close', () => {
        console.log('Browser tab closed.');
        process.exit(0);
    });
    const pending = new Map();
    let lastId = 0;
    socket.addEventListener('message', ({ data }) => {
        const { id, result, error } = JSON.parse(data);
        pending.get(id)?.(error ? Promise.reject(new Error(error.message)) : result);
        pending.delete(id);
    });
    return (method, params) => {
        const id = ++lastId;
        socket.send(JSON.stringify({ id, method, params }));
        return new Promise(resolve => pending.set(id, resolve));
    };
}

async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
}

/** PNG of the board as it is drawn, scaled to BOARD_IMAGE_PX per side. */
async function boardImage() {
    const { x, y, width, height, ratio } = await evaluate(`(() => {
        const { x, y, width, height } = document.querySelector('wc-chess-board').getBoundingClientRect();
        return { x, y, width, height, ratio: devicePixelRatio };
    })()`);
    const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        clip: { x, y, width, height, scale: BOARD_IMAGE_PX / (width * ratio) },
    });
    return Buffer.from(data, 'base64');
}

const GAME = "document.querySelector('wc-chess-board')?.game";

const READ_STATE = `(() => {
    const game = ${GAME};
    if (!game) return null;
    return {
        playing: game.getMode().name === 'playing',
        result: game.getResult(),
        myTurn: game.getTurn() === game.getPlayingAs(),
        animating: game.isAnimating(),
        side: game.getPlayingAs() === 1 ? 'White' : 'Black',
        fen: game.getFEN(),
        history: game.getHistorySANs(),
        legal: game.getLegalMoves().map(move => move.san),
    };
})()`;

const playMove = san => `(() => {
    const game = ${GAME};
    const move = game.getLegalMoves().find(candidate => candidate.san === ${JSON.stringify(san)});
    game.move({ ...move, userGenerated: true });
})()`;

const movetext = history => history
    .map((san, index) => (index % 2 ? san : `${index / 2 + 1}. ${san}`))
    .join(' ');

async function chooseMove({ side, fen, history, legal }) {
    if (legal.length === 1) return { san: legal[0], detail: 'forced' };
    const jevers = Jevers.new().chain(...models);
    if (withText && history.length) jevers.addText(`Chess game so far: ${movetext(history)}`);
    if (withText) jevers.addText(`FEN: ${fen}`);
    if (withImage) {
        jevers.addText(`The image shows the board, with ${side} at the bottom.`).addImage(await boardImage());
    }
    const startedAt = performance.now();
    const { provider, model, answers } = await jevers
        .choice('move', `It is ${side} to move. Which move is best?`, legal)
        .decide();
    if (answers.move.type === 'refusal') throw new Error(`${provider}:${model} refused to answer`);
    const { choice, probabilities } = answers.move;
    if (!legal.includes(choice)) throw new Error(`${provider}:${model} did not pick a legal move`);
    const percent = `${Math.round(probabilities[choice] * 100)}%`.padStart(4);
    return { san: choice, detail: `${percent}  ${provider}:${model}  ${Math.round(performance.now() - startedAt)}ms` };
}

const send = await connect((await openPage()).webSocketDebuggerUrl);
console.log(`Playing with ${models.join(' → ')}. Pick a bot and press Play in the browser window.`);

let started = false;
let answeredFen = null;
for (;;) {
    const state = await evaluate(READ_STATE);
    if (started && state && !state.playing) {
        console.log(`Game over: ${state.result}`);
        break;
    }
    if (state?.playing) started = true;
    if (state?.playing && state.myTurn && !state.animating && state.legal.length && state.fen !== answeredFen) {
        const move = await chooseMove(state);
        await evaluate(playMove(move.san));
        answeredFen = state.fen;
        const number = `${Math.floor(state.history.length / 2) + 1}${state.side === 'White' ? '.' : '…'}`;
        console.log(`${number.padEnd(5)}${move.san.padEnd(8)}${move.detail}`);
    }
    await sleep(POLL_MS);
}
process.exit(0);
