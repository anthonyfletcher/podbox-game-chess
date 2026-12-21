// Engine test bench, headless: printh lines carry the results for pbgvm.
// Phases, one after another: the book replays legally; perft, checking the
// incremental keys and evaluation against a recompute at every node; a few
// tactics; a self-play game; a game against a simulated player, pondering.

var SLICE = 25000;
var START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

var phase = 0;
var item = 0;
var units = 0, ticks = 0;
var LIST = new Int32Array(256);

function init() {
    chess.tables();
    book.load();
    var bad = 0, i;
    for (i = 0; i < book.LINES.length; i++) {
        chess.setfen(START);
        chess.root = 0;
        var l = book.LINES[i];
        for (var j = 0; j < l.length; j += 5) {
            var m = chess.parsemove(l.substring(j, j + 4));
            if (m == 0) {
                printh("book line " + i + " move " + l.substring(j, j + 4) + " not legal");
                bad++;
                break;
            }
            chess.gamemake(m);
        }
    }
    printh("book " + book.LINES.length + " lines, " + bad + " bad");
    pfbegin();
}

// Perft with keys checked: as the first prototype, plus check() at each node.
// The positions and their counts are the Chess Programming Wiki's
// (https://www.chessprogramming.org/Perft_Results, CC BY-SA 3.0); the
// second, Kiwipete, is Peter McKenzie's.
var PERFT = [
    ["kiwipete", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 3, 97862],
    ["pos3", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 4, 43238],
    ["pos4", "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 3, 9467],
    ["pos5", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 3, 62379]
];
var PIDX = new Int32Array(16), PEND = new Int32Array(16);
var pply = 0, pdepth = 0, pleaves = 0, perrs = 0;

function pfbegin() {
    chess.setfen(PERFT[item][1]);
    chess.root = 0;
    pdepth = PERFT[item][2]; pply = 0; pleaves = 0; perrs = 0;
    PIDX[0] = 0; PEND[0] = chess.gen(0);
}

function check() {
    var a = chess.k1, b = chess.k2, c = chess.evalsc, d = chess.npm;
    var n = 0, i;
    for (i = 48; i < 168; i++) if (chess.B[i] && chess.B[i] != 24) n++;
    if (n != chess.PCNT[0] + chess.PCNT[1]) perrs++;
    for (i = 0; i < chess.PCNT[0]; i++) if ((chess.B[chess.PLS[i]] & 24) != 8) perrs++;
    for (i = 16; i < 16 + chess.PCNT[1]; i++) if ((chess.B[chess.PLS[i]] & 24) != 16) perrs++;
    chess.recompute();
    if (a != chess.k1 || b != chess.k2 || c != chess.evalsc || d != chess.npm) {
        if (perrs < 5) printh("key mismatch score " + c + " want " + chess.evalsc
            + " npm " + d + " want " + chess.npm);
        perrs++;
    }
}

function pfrun() {
    var p = pply, m;
    while (unitsnow() < SLICE) {
        if (PIDX[p] >= PEND[p]) {
            if (p == 0) return 1;
            p--;
            chess.unmake(chess.MV[PIDX[p] - 1], p);
            continue;
        }
        m = chess.MV[PIDX[p]];
        PIDX[p]++;
        chess.make(m, p);
        if (chess.illegal()) { chess.unmake(m, p); continue; }
        if (chess.givescheck(m) != chess.incheck()) {
            if (perrs < 5) printh("givescheck wrong after " + chess.movestr(m));
            perrs++;
        }
        check();
        if (p + 1 == pdepth) { pleaves++; chess.unmake(m, p); continue; }
        p++;
        PIDX[p] = PEND[p - 1];
        PEND[p] = chess.gen(PIDX[p]);
    }
    pply = p;
    return 0;
}

// Tactics: [fen, level, answers].
var TACTICS = [
    ["6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", 3, "d1d8"],
    ["r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", 3, "d5c7"],
    ["r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4", 3, "h5f7"],
    ["r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 1", 4, "d5f6"]
];

function tbegin() {
    chess.setfen(TACTICS[item][0]);
    chess.root = 0;
    chess.think(chess.LEVELS[TACTICS[item][1]]);
}

function think_step() {
    var u0 = unitsnow();
    var fin = chess.run(SLICE);
    units += unitsnow() - u0;
    ticks++;
    return fin;
}

function report(what) {
    printh(what + " depth " + chess.done_depth + " nodes " + chess.nodes
        + " units " + units + " ticks " + ticks
        + " u/node " + (units / (chess.nodes + 1) | 0)
        + " score " + chess.bestscore);
    units = 0; ticks = 0;
}

// Self-play: white at level GW, black at GB, from the book.
var GW = 3, GB = 4, GMAX = 80;
var gplies = 0, gline = "";
var totnodes = 0, totunits = 0;

function gbegin() {
    chess.setfen(START);
    chess.root = 0;
    book.reset();
    gplies = 0; gline = "";
    gnext();
}

// Starts the next move of the self-play game; returns 1 if the game is over.
function gnext() {
    if (chess.legal(LIST) == 0 || gplies >= GMAX || chess.hm >= 100) return 1;
    var b = book.pick();
    if (b >= 0) {
        var n = chess.legal(LIST), bm = 0;
        for (var i = 0; i < n; i++) if (book.code(LIST[i]) == b) bm = LIST[i];
        gplay(bm, "book");
        return gnext();
    }
    chess.think(chess.LEVELS[chess.side == 16 ? GB : GW]);
    return 0;
}

function gplay(m, how) {
    var t = chess.movestr(m);
    if (LIST.indexOf(m) == -1) printh("ILLEGAL " + t);
    chess.gamemake(m);
    book.record(m);
    gline = gline + t + " ";
    gplies++;
    if (gplies % 16 == 0) { printh("game: " + gline); gline = ""; }
    if (how != "book") {
        totnodes += chess.nodes; totunits += units / 1000 | 0;
        report("ply " + gplies + " " + t);
    }
}

// Pondering: the engine plays black at level PL against a player who takes
// HUMAN ticks (20 seconds) a move and plays the engine's guess half the time.
var PL = 4, HUMAN = 660, PMAX = 40;
var PFEN = "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQ1RK1 w - - 0 7";
var pstate = 0;         // 0 the player is thinking, 1 the engine is
var pwait = 0, guess = 0, choice = 0, pondering = 0;
var hits = 0, misses = 0, hitwait = 0, misswait = 0, pplies = 0, ishit = 0;

function pbegin() {
    chess.setfen(PFEN);
    chess.root = 0;
    pplies = 0;
    phuman();
}

// The player's turn: choose their move now, and ponder on the guess.
function phuman() {
    var n = chess.legal(LIST);
    if (n == 0 || pplies >= PMAX) { pstate = 2; return; }
    guess = chess.ttmove();
    if (LIST.indexOf(guess) == -1) guess = 0;
    choice = guess && rnd(2) == 0 ? guess : LIST[rnd(n)];
    pondering = 0;
    if (guess) {
        chess.gamemake(guess);
        chess.think(chess.LEVELS[PL]);
        pondering = 1;
    }
    pstate = 0; pwait = 0; units = 0; ticks = 0;
}

function pupdate() {
    if (pstate == 0) {
        if (chess.searching) think_step();
        pwait++;
        if (pwait < HUMAN) return;
        if (pondering && choice == guess) {
            ishit = 1;
        } else {
            ishit = 0;
            if (pondering) {
                if (chess.searching) chess.stop();
                chess.gameunmake();
            }
            chess.gamemake(choice);
            pplies++;
            if (chess.legal(LIST) == 0) { pstate = 2; return; }
            chess.think(chess.LEVELS[PL]);
        }
        if (ishit) pplies++;
        pstate = 1; pwait = 0;
        return;
    }
    if (pstate == 1) {
        var fin = chess.searching ? think_step() : 1;
        pwait++;
        if (!fin) return;
        if (ishit) { hits++; hitwait += pwait; } else { misses++; misswait += pwait; }
        printh((ishit ? "hit " : "miss ") + chess.movestr(chess.bestmove)
            + " waited " + pwait + " ticks, nodes " + chess.nodes);
        chess.gamemake(chess.bestmove);
        pplies++;
        phuman();
    }
}

function update() {
    if (phase == 0) {
        if (!pfrun()) return;
        var s = PERFT[item];
        printh("perft " + s[0] + " d" + s[2] + " " + pleaves
            + (pleaves == s[3] ? " ok" : " WRONG want " + s[3])
            + ", key mismatches " + perrs);
        item++;
        if (item < PERFT.length) { pfbegin(); return; }
        phase = 1; item = 0; tbegin();
    } else if (phase == 1) {
        if (!think_step()) return;
        var t = chess.movestr(chess.bestmove);
        var ok = TACTICS[item][2].indexOf(t) != -1;
        report("tactic " + item + " " + t + (ok ? " ok" : " WRONG want " + TACTICS[item][2]));
        item++;
        if (item < TACTICS.length) { tbegin(); return; }
        phase = 2;
        gbegin();
    } else if (phase == 2) {
        if (!think_step()) return;
        gplay(chess.bestmove, "search");
        if (!gnext()) return;
        printh("game: " + gline);
        printh("game over after " + gplies + " plies, legal replies "
            + chess.legal(LIST) + ", units/node " + (totunits * 10 / (totnodes / 100) | 0));
        phase = 3;
        pbegin();
    } else if (phase == 3) {
        pupdate();
        if (pstate != 2) return;
        printh("ponder: hits " + hits + " avg wait " + (hits ? hitwait / hits | 0 : 0)
            + " ticks, misses " + misses + " avg wait "
            + (misses ? misswait / misses | 0 : 0) + " ticks");
        printh("done");
        phase = 4;
    }
}

function draw() {
    cls(1);
    print("CHESS ENGINE TEST " + phase, 2, 2, 7);
}
