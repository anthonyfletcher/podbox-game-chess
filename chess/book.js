// Opening book: main lines as moves from the start, matched against the
// game's moves so far. A move is played from the book only while the game
// has followed some line move for move; a transposition is not recognised.
// Moves are kept as codes, from * 64 + to with squares a1 = 0 to h8 = 63:
// the game's history is numbers, never a string that grows with it.

var LINES = [
    "e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8",
    "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 e8g8",
    "e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8e7 e1g1 e8g8",
    "e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 d4c6 b7c6",
    "e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5 f1d3",
    "e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5 d4b3",
    "e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 d7d6",
    "e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 b8c6 b1c3 d8c7",
    "e2e4 c7c5 c2c3 g8f6 e4e5 f6d5 d2d4 c5d4 g1f3 b8c6",
    "e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7 g5e7 d8e7",
    "e2e4 e7e6 d2d4 d7d5 b1c3 f8b4 e4e5 c7c5 a2a3 b4c3 b2c3",
    "e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6 g1f3 d8b6",
    "e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6 h2h4 h7h6",
    "e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6 f1e2",
    "e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3 c8f5",
    "e2e4 d7d6 d2d4 g8f6 b1c3 g7g6 g1f3 f8g7 f1e2 e8g8 e1g1",
    "d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 h7h6",
    "d2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3 e7e6 f1c4 c7c5 e1g1 a7a6",
    "d2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5 e2e3 e7e6",
    "d2d4 d7d5 c1f4 g8f6 e2e3 e7e6 g1f3 c7c5 c2c3 b8c6",
    "d2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5 e1g1 b8c6",
    "d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5",
    "d2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8b7 f1g2 f8e7 e1g1 e8g8",
    "d2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3 b2c3 f8g7",
    "d2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 f8e7 g1f3 e8g8 e1g1 d5c4",
    "d2d4 g8f6 c2c4 c7c5 d4d5 e7e6 b1c3 e6d5 c4d5 d7d6 e2e4 g7g6",
    "d2d4 f7f5 g2g3 g8f6 f1g2 e7e6 g1f3 f8e7 e1g1 e8g8 c2c4 d7d6",
    "c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5",
    "c2c4 c7c5 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7 g1f3 g8f6",
    "g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d3 e8g8",
    "g1f3 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 d2d4 e8g8"
];

// The lines as codes: line i is BM[BS[i] .. BS[i] + BL[i]).
var BM = new Int32Array(512);
var BS = new Int32Array(32), BL = new Int32Array(32);
var PLAYED = new Int32Array(640);   // the game's moves as codes
var nplayed = 0;
var inbook = 1;             // the game so far is the start of some line
var CANDS = new Int32Array(32);

function sq64(t, i) {
    return "12345678".indexOf(t[i + 1]) * 8 + "abcdefgh".indexOf(t[i]);
}

// Turns LINES into codes; call once.
function load() {
    var at = 0;
    for (var i = 0; i < LINES.length; i++) {
        var l = LINES[i];
        BS[i] = at;
        for (var j = 0; j + 4 <= l.length; j += 5) BM[at++] = sq64(l, j) * 64 + sq64(l, j + 2);
        BL[i] = at - BS[i];
    }
}

// A move's code, from the engine's square numbering.
function code(m) {
    var f = m & 255, t = (m >> 8) & 255;
    return (((f >> 4) - 3) * 8 + (f & 7)) * 64 + ((t >> 4) - 3) * 8 + (t & 7);
}

// Call after each game move.
function record(m) {
    PLAYED[nplayed++] = code(m);
}

function reset() {
    nplayed = 0;
    inbook = 1;
}

// After a take-back: keeps the first n moves.
function cut(n) {
    nplayed = n;
    inbook = 1;
}

// A book move's code for the game so far, or -1.
function pick() {
    if (!inbook) return -1;
    var n = nplayed, k = 0;
    for (var i = 0; i < LINES.length; i++) {
        if (BL[i] <= n) continue;
        var b = BS[i], j = 0;
        while (j < n && BM[b + j] == PLAYED[j]) j++;
        if (j == n) CANDS[k++] = BM[b + n];
    }
    if (k == 0) { inbook = 0; return -1; }
    return CANDS[rnd(k)];
}
