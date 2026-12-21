// Chess engine: board, move generation, and an alpha-beta search that runs
// a slice per tick.
//
// Parts: the board and its tables; setfen; attacked; move generation;
// make/unmake, which keep the hash keys, the evaluation, the non-pawn
// material and the piece lists up to date; check and pin tests; the search,
// an explicit-stack negamax (iterative deepening, position table, null
// move, check extension, killers and history, quiescence) driven by run();
// game moves and text.
//
// The board is 0x88 shifted up three ranks: square = rank * 16 + file + 48,
// a1 = 48, h8 = 167. Every other cell of B holds OFF, so a ray or a jump
// stops on reading the board, with no bounds test. Pieces: type 1-6
// (P N B R Q K) | WHITE or BLACK; (q & 24) is a cell's colour, OFF matching
// neither. A move is from | to << 8 | promo << 16 | flag << 20, flag 1 a
// double push, 2 en passant, 3 castling. Moves are pseudo-legal; a move
// that may expose the mover's king is tested after make().
//
// Undo slots: the move made from game ply g uses slot g; the search, rooted
// at game ply root, uses slot root + p for the move made at search ply p.
// U_K2 is thereby the history of positions that repetition looks back over.

var WHITE = 8, BLACK = 16, OFF = 24;
var B = new Uint8Array(208);
var side = 8;               // WHITE or BLACK: the mover
var ep = -1;                // the en passant target square, or -1
var castle = 0;             // 1 white short, 2 white long, 4 black short, 8 black long
var hm = 0;                 // half-moves since a capture or pawn move
var ksq = new Int32Array(2);    // [side >> 4]
var k1 = 0, k2 = 0;         // hash: k1 picks the table entry, k2 confirms it
var evalsc = 0;             // material and placement, from white's side
var npm = 0;                // non-pawn material, both sides

var BD = [-17, -15, 15, 17];
var RD = [-16, -1, 1, 16];
var KG = [-17, -16, -15, -1, 1, 15, 16, 17];
var KN = [-33, -31, -18, -14, 14, 18, 31, 33];
var CM = new Uint8Array(208);   // castle &= CM[from] & CM[to]
var DIRT = new Int32Array(239); // [a - b + 119]: the step from b toward a, or 0
var KNT = new Uint8Array(239);  // [a - b + 119]: a knight's move apart
var VAL = [0, 100, 320, 330, 500, 900, 0, 0];
var NPV = [0, 0, 320, 330, 500, 900, 0, 0];

// Piece lists: white's squares in PLS[0..PCNT[0]), black's from 16.
// PIX[sq] is the square's index in PLS.
var PLS = new Int32Array(32);
var PCNT = new Int32Array(2);
var PIX = new Uint8Array(208);

var SLOTS = 640;
var U_CAP = new Uint8Array(SLOTS);
var U_CAS = new Uint8Array(SLOTS);
var U_EP = new Int32Array(SLOTS);
var U_HM = new Int32Array(SLOTS);
var U_K1 = new Int32Array(SLOTS);
var U_K2 = new Int32Array(SLOTS);
var U_SC = new Int32Array(SLOTS);
var U_NPM = new Int32Array(SLOTS);

// Indexed by piece * 128 + square: piece and square never overlap a
// neighbour's span, since squares run 48 to 167.
var PCSQ = 22 * 128 + 168;
var Z1 = new Int32Array(PCSQ), Z2 = new Int32Array(PCSQ);
var PV = new Int32Array(PCSQ);      // value and placement, from its own side
var ZC1 = new Int32Array(16), ZC2 = new Int32Array(16);
var ZE1 = new Int32Array(8), ZE2 = new Int32Array(8);
var ZS1 = 0, ZS2 = 0;

// Placement tables, rank 8 first as written: Tomasz Michniewski's Simplified
// Evaluation Function, as the Chess Programming Wiki gives it
// (https://www.chessprogramming.org/Simplified_Evaluation_Function,
// CC BY-SA 3.0).
var T_P = [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0];
var T_N = [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50];
var T_B = [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20];
var T_R = [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0];
var T_Q = [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20];
var T_K = [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20];
var T_KE = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
// What the king's endgame table adds over its middlegame one, once npm is
// at or below ENDGAME, each from its own side.
var KDW = new Int32Array(208), KDB = new Int32Array(208);
var ENDGAME = 1700;

var seed = 12345;

function rand32() {
    seed = seed * 1103515245 + 12345;
    var a = (seed >> 16) & 0xffff;
    seed = seed * 1103515245 + 12345;
    return (a << 16) | ((seed >> 16) & 0xffff);
}

function tables() {
    var all = [null, T_P, T_N, T_B, T_R, T_Q, T_K];
    var t, i, j, k;
    for (t = 1; t <= 6; t++) {
        for (i = 0; i < 64; i++) {
            var r = 7 - (i >> 3), f = i & 7;
            var w = r * 16 + f + 48, b = (7 - r) * 16 + f + 48;
            PV[((WHITE | t) << 7) + w] = all[t][i] + VAL[t];
            PV[((BLACK | t) << 7) + b] = all[t][i] + VAL[t];
            if (t == 6) {
                KDW[w] = T_KE[i] - T_K[i];
                KDB[b] = T_KE[i] - T_K[i];
            }
        }
    }
    for (j = 0; j < 8; j++)
        for (k = 1; k < 8; k++) DIRT[KG[j] * k + 119] = KG[j];
    for (j = 0; j < 8; j++) KNT[KN[j] + 119] = 1;
    for (j = 0; j < PCSQ; j++) { Z1[j] = rand32(); Z2[j] = rand32(); }
    for (j = 0; j < 16; j++) { ZC1[j] = rand32(); ZC2[j] = rand32(); }
    for (j = 0; j < 8; j++) { ZE1[j] = rand32(); ZE2[j] = rand32(); }
    ZS1 = rand32(); ZS2 = rand32();
}

function padd(sq, c) {
    var i = (c & 16) + PCNT[c >> 4]++;
    PLS[i] = sq; PIX[sq] = i;
}

function premove(sq, c) {
    var i = PIX[sq], last = (c & 16) + --PCNT[c >> 4];
    var ls = PLS[last];
    PLS[i] = ls; PIX[ls] = i;
}

function pmove(from, to) {
    var i = PIX[from];
    PLS[i] = to; PIX[to] = i;
}

// k1, k2, evalsc, npm and the piece lists from the board as it stands.
function recompute() {
    k1 = 0; k2 = 0; evalsc = 0; npm = 0;
    PCNT[0] = 0; PCNT[1] = 0;
    for (var sq = 48; sq < 168; sq++) {
        var p = B[sq];
        if (p == 0 || p == OFF) continue;
        padd(sq, p);
        k1 ^= Z1[(p << 7) + sq]; k2 ^= Z2[(p << 7) + sq];
        evalsc += p & BLACK ? -PV[(p << 7) + sq] : PV[(p << 7) + sq];
        npm += NPV[p & 7];
    }
    k1 ^= ZC1[castle]; k2 ^= ZC2[castle];
    if (ep >= 0) { k1 ^= ZE1[ep & 7]; k2 ^= ZE2[ep & 7]; }
    if (side == BLACK) { k1 ^= ZS1; k2 ^= ZS2; }
}

function setfen(f) {
    var i, r, file, c;
    fill(B, OFF);
    for (r = 0; r < 8; r++) for (file = 0; file < 8; file++) B[r * 16 + file + 48] = 0;
    fill(CM, 15);
    CM[48] = 13; CM[52] = 12; CM[55] = 14;
    CM[160] = 7; CM[164] = 3; CM[167] = 11;
    i = 0; r = 7; file = 0;
    while (true) {
        c = f[i++];
        if (c == " ") break;
        if (c == "/") { r--; file = 0; continue; }
        var k = "12345678".indexOf(c);
        if (k != -1) { file += k + 1; continue; }
        var col = BLACK;
        var t = "pnbrqk".indexOf(c);
        if (t == -1) { t = "PNBRQK".indexOf(c); col = WHITE; }
        B[r * 16 + file + 48] = col | (t + 1);
        if (t == 5) ksq[col >> 4] = r * 16 + file + 48;
        file++;
    }
    side = f[i] == "w" ? WHITE : BLACK;
    i += 2;
    castle = 0;
    while ((c = f[i++]) != " ") {
        if (c == "K") castle |= 1;
        else if (c == "Q") castle |= 2;
        else if (c == "k") castle |= 4;
        else if (c == "q") castle |= 8;
    }
    ep = -1;
    if (f[i] != "-") {
        ep = "12345678".indexOf(f[i + 1]) * 16 + "abcdefgh".indexOf(f[i]) + 48;
        i++;
    }
    i += 2;
    hm = i < f.length ? parseInt(f.substring(i, f.indexOf(" ", i))) : 0;
    recompute();
}

// Whether side by attacks sq.
function attacked(sq, by) {
    var s, q, d, i;
    if (by == WHITE) { if (B[sq - 15] == 9 || B[sq - 17] == 9) return 1; }
    else if (B[sq + 15] == 17 || B[sq + 17] == 17) return 1;
    var kn = by | 2, kg = by | 6, bi = by | 3, ro = by | 4, qu = by | 5;
    if (B[sq - 33] == kn || B[sq - 31] == kn || B[sq - 18] == kn ||
        B[sq - 14] == kn || B[sq + 14] == kn || B[sq + 18] == kn ||
        B[sq + 31] == kn || B[sq + 33] == kn) return 1;
    if (B[sq - 17] == kg || B[sq - 16] == kg || B[sq - 15] == kg ||
        B[sq - 1] == kg || B[sq + 1] == kg || B[sq + 15] == kg ||
        B[sq + 16] == kg || B[sq + 17] == kg) return 1;
    for (i = 0; i < 4; i++) {
        d = BD[i];
        s = sq + d; q = B[s];
        while (q == 0) { s += d; q = B[s]; }
        if (q == bi || q == qu) return 1;
        d = RD[i];
        s = sq + d; q = B[s];
        while (q == 0) { s += d; q = B[s]; }
        if (q == ro || q == qu) return 1;
    }
    return 0;
}

// Move generation writes into MV from a given index and returns the index
// after the last; with caps set it writes only captures and promotions.
var MV = new Int32Array(4096);
var MS = new Int32Array(4096);      // each move's ordering score
var caps = 0;

function promos(from, to, n) {
    var m = from | (to << 8);
    MV[n++] = m | (5 << 16);
    MV[n++] = m | (4 << 16);
    MV[n++] = m | (3 << 16);
    MV[n++] = m | (2 << 16);
    return n;
}

function wpawn(sq, n) {
    var to = sq + 16, rank = sq >> 4;
    if (rank == 9) {
        if (B[to] == 0) n = promos(sq, to, n);
        if ((B[to - 1] & 24) == BLACK) n = promos(sq, to - 1, n);
        if ((B[to + 1] & 24) == BLACK) n = promos(sq, to + 1, n);
        return n;
    }
    if (!caps && B[to] == 0) {
        MV[n++] = sq | (to << 8);
        if (rank == 4 && B[to + 16] == 0) MV[n++] = sq | ((to + 16) << 8) | (1 << 20);
    }
    if ((B[to - 1] & 24) == BLACK) MV[n++] = sq | ((to - 1) << 8);
    else if (to - 1 == ep) MV[n++] = sq | ((to - 1) << 8) | (2 << 20);
    if ((B[to + 1] & 24) == BLACK) MV[n++] = sq | ((to + 1) << 8);
    else if (to + 1 == ep) MV[n++] = sq | ((to + 1) << 8) | (2 << 20);
    return n;
}

function bpawn(sq, n) {
    var to = sq - 16, rank = sq >> 4;
    if (rank == 4) {
        if (B[to] == 0) n = promos(sq, to, n);
        if ((B[to - 1] & 24) == WHITE) n = promos(sq, to - 1, n);
        if ((B[to + 1] & 24) == WHITE) n = promos(sq, to + 1, n);
        return n;
    }
    if (!caps && B[to] == 0) {
        MV[n++] = sq | (to << 8);
        if (rank == 9 && B[to - 16] == 0) MV[n++] = sq | ((to - 16) << 8) | (1 << 20);
    }
    if ((B[to - 1] & 24) == WHITE) MV[n++] = sq | ((to - 1) << 8);
    else if (to - 1 == ep) MV[n++] = sq | ((to - 1) << 8) | (2 << 20);
    if ((B[to + 1] & 24) == WHITE) MV[n++] = sq | ((to + 1) << 8);
    else if (to + 1 == ep) MV[n++] = sq | ((to + 1) << 8) | (2 << 20);
    return n;
}

// Bishop and rook moves, one ray after another.
function bishop(sq, n, them) {
    var b = sq * 257, to, q, m;
    if (caps) {
        to = sq - 17; q = B[to];
        while (q == 0) { to -= 17; q = B[to]; }
        if ((q & 24) == them) MV[n++] = b + ((to - sq) << 8);
        to = sq - 15; q = B[to];
        while (q == 0) { to -= 15; q = B[to]; }
        if ((q & 24) == them) MV[n++] = b + ((to - sq) << 8);
        to = sq + 15; q = B[to];
        while (q == 0) { to += 15; q = B[to]; }
        if ((q & 24) == them) MV[n++] = b + ((to - sq) << 8);
        to = sq + 17; q = B[to];
        while (q == 0) { to += 17; q = B[to]; }
        if ((q & 24) == them) MV[n++] = b + ((to - sq) << 8);
        return n;
    }
    to = sq - 17; q = B[to]; m = b - 4352;
    while (q == 0) { MV[n++] = m; to -= 17; m -= 4352; q = B[to]; }
    if ((q & 24) == them) MV[n++] = m;
    to = sq - 15; q = B[to]; m = b - 3840;
    while (q == 0) { MV[n++] = m; to -= 15; m -= 3840; q = B[to]; }
    if ((q & 24) == them) MV[n++] = m;
    to = sq + 15; q = B[to]; m = b + 3840;
    while (q == 0) { MV[n++] = m; to += 15; m += 3840; q = B[to]; }
    if ((q & 24) == them) MV[n++] = m;
    to = sq + 17; q = B[to]; m = b + 4352;
    while (q == 0) { MV[n++] = m; to += 17; m += 4352; q = B[to]; }
    if ((q & 24) == them) MV[n++] = m;
    return n;
}

function rook(sq, n, them) {
    var b = sq * 257, to, q, m;
    if (caps) {
        to = sq - 16; q = B[to];
        while (q == 0) { to -= 16; q = B[to]; }
        if ((q & 24) == them) MV[n++] = b + ((to - sq) << 8);
        to = sq - 1; q = B[to];
        while (q == 0) { to -= 1; q = B[to]; }
        if ((q & 24) == them) MV[n++] = b + ((to - sq) << 8);
        to = sq + 1; q = B[to];
        while (q == 0) { to += 1; q = B[to]; }
        if ((q & 24) == them) MV[n++] = b + ((to - sq) << 8);
        to = sq + 16; q = B[to];
        while (q == 0) { to += 16; q = B[to]; }
        if ((q & 24) == them) MV[n++] = b + ((to - sq) << 8);
        return n;
    }
    to = sq - 16; q = B[to]; m = b - 4096;
    while (q == 0) { MV[n++] = m; to -= 16; m -= 4096; q = B[to]; }
    if ((q & 24) == them) MV[n++] = m;
    to = sq - 1; q = B[to]; m = b - 256;
    while (q == 0) { MV[n++] = m; to -= 1; m -= 256; q = B[to]; }
    if ((q & 24) == them) MV[n++] = m;
    to = sq + 1; q = B[to]; m = b + 256;
    while (q == 0) { MV[n++] = m; to += 1; m += 256; q = B[to]; }
    if ((q & 24) == them) MV[n++] = m;
    to = sq + 16; q = B[to]; m = b + 4096;
    while (q == 0) { MV[n++] = m; to += 16; m += 4096; q = B[to]; }
    if ((q & 24) == them) MV[n++] = m;
    return n;
}

// Knight and king moves, unrolled: b + d * 256 is the move from sq by d.
function knight(sq, n, them) {
    var b = sq * 257, q;
    if (caps) {
        if ((B[sq - 33] & 24) == them) MV[n++] = b - 8448;
        if ((B[sq - 31] & 24) == them) MV[n++] = b - 7936;
        if ((B[sq - 18] & 24) == them) MV[n++] = b - 4608;
        if ((B[sq - 14] & 24) == them) MV[n++] = b - 3584;
        if ((B[sq + 14] & 24) == them) MV[n++] = b + 3584;
        if ((B[sq + 18] & 24) == them) MV[n++] = b + 4608;
        if ((B[sq + 31] & 24) == them) MV[n++] = b + 7936;
        if ((B[sq + 33] & 24) == them) MV[n++] = b + 8448;
        return n;
    }
    q = B[sq - 33]; if (q == 0 || (q & 24) == them) MV[n++] = b - 8448;
    q = B[sq - 31]; if (q == 0 || (q & 24) == them) MV[n++] = b - 7936;
    q = B[sq - 18]; if (q == 0 || (q & 24) == them) MV[n++] = b - 4608;
    q = B[sq - 14]; if (q == 0 || (q & 24) == them) MV[n++] = b - 3584;
    q = B[sq + 14]; if (q == 0 || (q & 24) == them) MV[n++] = b + 3584;
    q = B[sq + 18]; if (q == 0 || (q & 24) == them) MV[n++] = b + 4608;
    q = B[sq + 31]; if (q == 0 || (q & 24) == them) MV[n++] = b + 7936;
    q = B[sq + 33]; if (q == 0 || (q & 24) == them) MV[n++] = b + 8448;
    return n;
}

function king(sq, n, them) {
    var b = sq * 257, q;
    if (caps) {
        if ((B[sq - 17] & 24) == them) MV[n++] = b - 4352;
        if ((B[sq - 16] & 24) == them) MV[n++] = b - 4096;
        if ((B[sq - 15] & 24) == them) MV[n++] = b - 3840;
        if ((B[sq - 1] & 24) == them) MV[n++] = b - 256;
        if ((B[sq + 1] & 24) == them) MV[n++] = b + 256;
        if ((B[sq + 15] & 24) == them) MV[n++] = b + 3840;
        if ((B[sq + 16] & 24) == them) MV[n++] = b + 4096;
        if ((B[sq + 17] & 24) == them) MV[n++] = b + 4352;
        return n;
    }
    q = B[sq - 17]; if (q == 0 || (q & 24) == them) MV[n++] = b - 4352;
    q = B[sq - 16]; if (q == 0 || (q & 24) == them) MV[n++] = b - 4096;
    q = B[sq - 15]; if (q == 0 || (q & 24) == them) MV[n++] = b - 3840;
    q = B[sq - 1]; if (q == 0 || (q & 24) == them) MV[n++] = b - 256;
    q = B[sq + 1]; if (q == 0 || (q & 24) == them) MV[n++] = b + 256;
    q = B[sq + 15]; if (q == 0 || (q & 24) == them) MV[n++] = b + 3840;
    q = B[sq + 16]; if (q == 0 || (q & 24) == them) MV[n++] = b + 4096;
    q = B[sq + 17]; if (q == 0 || (q & 24) == them) MV[n++] = b + 4352;
    return n;
}

function gen(n) {
    var us = side, them = side ^ 24;
    var k = us & 16, kend = k + PCNT[us >> 4];
    for (; k < kend; k++) {
        var sq = PLS[k];
        var t = B[sq] & 7;
        if (t == 1) n = us == WHITE ? wpawn(sq, n) : bpawn(sq, n);
        else if (t == 2) n = knight(sq, n, them);
        else if (t == 3) n = bishop(sq, n, them);
        else if (t == 4) n = rook(sq, n, them);
        else if (t == 5) { n = bishop(sq, n, them); n = rook(sq, n, them); }
        else n = king(sq, n, them);
    }
    if (caps) return n;
    if (us == WHITE) {
        if ((castle & 1) && B[53] == 0 && B[54] == 0
            && !attacked(52, BLACK) && !attacked(53, BLACK))
            MV[n++] = 52 | (54 << 8) | (3 << 20);
        if ((castle & 2) && B[51] == 0 && B[50] == 0 && B[49] == 0
            && !attacked(52, BLACK) && !attacked(51, BLACK))
            MV[n++] = 52 | (50 << 8) | (3 << 20);
    } else {
        if ((castle & 4) && B[165] == 0 && B[166] == 0
            && !attacked(164, WHITE) && !attacked(165, WHITE))
            MV[n++] = 164 | (166 << 8) | (3 << 20);
        if ((castle & 8) && B[163] == 0 && B[162] == 0 && B[161] == 0
            && !attacked(164, WHITE) && !attacked(163, WHITE))
            MV[n++] = 164 | (162 << 8) | (3 << 20);
    }
    return n;
}

function make(m, s) {
    var from = m & 255, to = (m >> 8) & 255, flag = m >> 20;
    var promo = (m >> 16) & 15;
    var p = B[from], cap = B[to];
    U_CAP[s] = cap; U_CAS[s] = castle; U_EP[s] = ep; U_HM[s] = hm;
    U_K1[s] = k1; U_K2[s] = k2; U_SC[s] = evalsc; U_NPM[s] = npm;
    var zi = p << 7, zc;
    k1 ^= Z1[zi + from] ^ Z1[zi + to];
    k2 ^= Z2[zi + from] ^ Z2[zi + to];
    var d = PV[zi + to] - PV[zi + from];
    hm++;
    if (cap) {
        premove(to, side ^ 24);
        zc = (cap << 7) + to;
        k1 ^= Z1[zc]; k2 ^= Z2[zc];
        d += PV[zc];
        npm -= NPV[cap & 7];
        hm = 0;
    }
    if ((p & 7) == 1) hm = 0;
    B[to] = p; B[from] = 0;
    pmove(from, to);
    if (ep >= 0) { k1 ^= ZE1[ep & 7]; k2 ^= ZE2[ep & 7]; }
    ep = -1;
    if (flag == 1) {
        ep = (from + to) >> 1;
        k1 ^= ZE1[ep & 7]; k2 ^= ZE2[ep & 7];
    } else if (flag == 2) {
        var cs = side == WHITE ? to - 16 : to + 16;
        zc = (B[cs] << 7) + cs;
        B[cs] = 0;
        premove(cs, side ^ 24);
        k1 ^= Z1[zc]; k2 ^= Z2[zc];
        d += PV[zc];
    } else if (flag == 3) {
        var rf = to > from ? from + 3 : from - 4;
        var rt = to > from ? from + 1 : from - 1;
        var zr = B[rf] << 7;
        B[rt] = B[rf]; B[rf] = 0;
        pmove(rf, rt);
        k1 ^= Z1[zr + rf] ^ Z1[zr + rt];
        k2 ^= Z2[zr + rf] ^ Z2[zr + rt];
        d += PV[zr + rt] - PV[zr + rf];
    }
    if (promo) {
        var zp = (side | promo) << 7;
        B[to] = side | promo;
        k1 ^= Z1[zi + to] ^ Z1[zp + to];
        k2 ^= Z2[zi + to] ^ Z2[zp + to];
        d += PV[zp + to] - PV[zi + to];
        npm += NPV[promo];
    }
    if ((p & 7) == 6) ksq[side >> 4] = to;
    var nc = castle & CM[from] & CM[to];
    if (nc != castle) {
        k1 ^= ZC1[castle] ^ ZC1[nc]; k2 ^= ZC2[castle] ^ ZC2[nc];
        castle = nc;
    }
    evalsc += side == WHITE ? d : -d;
    side ^= 24;
    k1 ^= ZS1; k2 ^= ZS2;
}

function unmake(m, s) {
    side ^= 24;
    var from = m & 255, to = (m >> 8) & 255, flag = m >> 20;
    var p = B[to];
    if ((m >> 16) & 15) p = side | 1;
    B[from] = p; B[to] = U_CAP[s];
    pmove(to, from);
    if (U_CAP[s]) padd(to, side ^ 24);
    if (flag == 2) {
        var cs = side == WHITE ? to - 16 : to + 16;
        B[cs] = (side ^ 24) | 1;
        padd(cs, side ^ 24);
    } else if (flag == 3) {
        if (to > from) { B[from + 3] = B[from + 1]; B[from + 1] = 0; pmove(from + 1, from + 3); }
        else { B[from - 4] = B[from - 1]; B[from - 1] = 0; pmove(from - 1, from - 4); }
    }
    if ((p & 7) == 6) ksq[side >> 4] = from;
    castle = U_CAS[s]; ep = U_EP[s]; hm = U_HM[s];
    k1 = U_K1[s]; k2 = U_K2[s]; evalsc = U_SC[s]; npm = U_NPM[s];
}

// Passing the move, for null-move pruning. hm is cleared so that
// repetition does not look back across it.
function makenull(s) {
    U_EP[s] = ep; U_HM[s] = hm; U_K1[s] = k1; U_K2[s] = k2;
    if (ep >= 0) { k1 ^= ZE1[ep & 7]; k2 ^= ZE2[ep & 7]; }
    ep = -1; hm = 0;
    side ^= 24;
    k1 ^= ZS1; k2 ^= ZS2;
}

function unmakenull(s) {
    side ^= 24;
    ep = U_EP[s]; hm = U_HM[s]; k1 = U_K1[s]; k2 = U_K2[s];
}

// After make(): whether the side that moved left its king attacked.
function illegal() {
    return attacked(ksq[(side ^ 24) >> 4], side);
}

function incheck() {
    return attacked(ksq[side >> 4], side ^ 24);
}

// Whether a slider of type t moves along step d: 3 diagonals, 4 lines, 5 both.
function slides(t, d) {
    if (t == 5) return 1;
    var diag = d == 15 || d == -15 || d == 17 || d == -17;
    return diag ? t == 3 : t == 4;
}

// Before a move from sq: whether the mover's piece there is pinned to its
// king by an enemy slider (it may still move along the pin).
function pinned(sq) {
    var K = ksq[side >> 4];
    var d = DIRT[sq - K + 119];
    if (d == 0) return 0;
    var s = K + d;
    while (B[s] == 0) s += d;
    if (s != sq) return 0;
    s += d;
    var q = B[s];
    while (q == 0) { s += d; q = B[s]; }
    return (q & 24) == (side ^ 24) && (q & 7) >= 3 && (q & 7) <= 5 && slides(q & 7, d);
}

// After make(m): whether the side now to move is in check. Looks only at
// the moved piece and the line it left; en passant and castling, which
// move a second piece, ask incheck().
function givescheck(m) {
    if ((m >> 20) >= 2) return incheck();
    var from = m & 255, to = (m >> 8) & 255;
    var K = ksq[side >> 4], us = side ^ 24;
    var t = B[to] & 7, d, s, q;
    if (t == 1) {
        if (us == WHITE ? K == to + 15 || K == to + 17 : K == to - 15 || K == to - 17)
            return 1;
    } else if (t == 2) {
        if (KNT[K - to + 119]) return 1;
    } else if (t != 6) {
        d = DIRT[K - to + 119];
        if (d && slides(t, d)) {
            s = to + d;
            while (s != K && B[s] == 0) s += d;
            if (s == K) return 1;
        }
    }
    d = DIRT[from - K + 119];
    if (d == 0) return 0;
    s = K + d; q = B[s];
    while (q == 0) { s += d; q = B[s]; }
    return (q & 24) == us && (q & 7) >= 3 && (q & 7) <= 5 && slides(q & 7, d);
}

// The evaluation from the mover's side.
function evaluate() {
    var e = evalsc;
    if (npm <= ENDGAME) e += KDW[ksq[0]] - KDB[ksq[1]];
    return side == WHITE ? e : -e;
}

// The position table: four ints an entry, k2, move, score, depth << 2 | bound.
var TTN = 4096;      // 64 KB: half the heap free leaves room for a long session
var TT = new Int32Array(TTN * 4);
var EXACT = 1, LOWER = 2, UPPER = 3;
var INF = 32000, MATE = 30000, MATED = 29000;  // beyond MATED is a mate score

function ttstore(p, depth, bound, sc, m) {
    var e = (k1 & (TTN - 1)) << 2;
    if (TT[e] == k2 && (TT[e + 3] >> 2) > depth && bound != EXACT) return;
    if (sc > MATED) sc += p; else if (sc < -MATED) sc -= p;
    TT[e] = k2; TT[e + 1] = m; TT[e + 2] = sc; TT[e + 3] = (depth << 2) | bound;
}

// The table's move for this position, or 0.
function ttmove() {
    var e = (k1 & (TTN - 1)) << 2;
    return TT[e] == k2 ? TT[e + 1] : 0;
}

// The search. Each ply p has its window, depth, move list and best so far;
// PATH[p] is the move made from ply p to reach p + 1 (0 for a null move).
// run() is a state machine: ENTER a node, GEN its moves, NEXT tries the
// next move, RET hands rv, the value of node p, back to ply p - 1.
var MAXPLY = 40;
var ALPHA = new Int32Array(MAXPLY + 1), ALPHA0 = new Int32Array(MAXPLY + 1);
var BETA = new Int32Array(MAXPLY + 1);
var DEPTH = new Int32Array(MAXPLY + 1);
var BEST = new Int32Array(MAXPLY + 1), BESTMV = new Int32Array(MAXPLY + 1);
var IDX = new Int32Array(MAXPLY + 1), END = new Int32Array(MAXPLY + 1);
var PATH = new Int32Array(MAXPLY + 1), TTMV = new Int32Array(MAXPLY + 1);
var LEGAL = new Int32Array(MAXPLY + 1);
// CHECK: the mover is in check, known only at depth 0 and above; below it
// a capture can leave a check unanswered, and the reply that takes the king
// returns MATE, ruling that capture out.
var GIVES = new Uint8Array(MAXPLY + 1);   // the move into ply p gave check
var CHECK = new Uint8Array(MAXPLY + 1), NULLOK = new Uint8Array(MAXPLY + 1);
var KILL1 = new Int32Array(MAXPLY + 1), KILL2 = new Int32Array(MAXPLY + 1);
// ORD: 1 the table's move is first and the rest unscored, 3 it has been
// tried and the rest still unscored, 2 scored.
var ORD = new Uint8Array(MAXPLY + 1);
// The move under search at ply p was reduced (RED) or given a null window
// (NARROW); either is searched again in full if it beats alpha.
var RED = new Uint8Array(MAXPLY + 1), NARROW = new Uint8Array(MAXPLY + 1);
// The static evaluation at ply p, taken at depths 1 and 2 for futility:
// a quiet move there that cannot bring it within FUTILE[d] of alpha is
// not searched.
var SEV = new Int32Array(MAXPLY + 1);
var FUTILE = [0, 150, 400];
var HIST = new Int32Array(PCSQ);

var ENTER = 0, GEN = 1, NEXT = 2, RET = 3;
var mode = 0, sp = 0, rv = 0;
var root = 0;               // game plies played: the search's first slot
var searching = 0;
var budget = 0, nodes = 0;
var iter = 0;               // the depth of the iteration under way
var done_depth = 0;         // the deepest iteration completed
var bestmove = 0, bestscore = 0;
var MAXDEPTH = 30;

// The levels, as node budgets: the same strength whatever the music costs.
// Middlegame depths reached: 3000 about 4, 8000 about 5, 20000 about 6,
// 50000 about 7, 120000 about 8.
var LEVELS = [300, 1000, 3000, 8000, 20000, 50000, 120000, 300000];

function think(nodebudget) {
    budget = nodebudget;
    nodes = 0; bestmove = 0; bestscore = 0; done_depth = 0;
    fill(KILL1, 0); fill(KILL2, 0); fill(HIST, 0);
    iter = 1;
    sp = 0; mode = ENTER;
    ALPHA[0] = -INF; BETA[0] = INF; DEPTH[0] = 1; NULLOK[0] = 0;
    searching = 1;
}

// Takes back the moves on the search's path, leaving the root position.
function stop() {
    for (var q = sp - 1; q >= 0; q--) {
        if (PATH[q] == 0) unmakenull(root + q);
        else unmake(PATH[q], root + q);
    }
    sp = 0;
    searching = 0;
}

// In quiescence: whether capture m cannot matter -- it cannot lift best
// past alpha, or a bigger piece takes one a pawn defends.
function skipcap(m, best, alpha) {
    var to = (m >> 8) & 255, vic = VAL[B[to] & 7];
    if ((m >> 20) == 2) return 0;
    if (best + vic + 200 <= alpha) return 1;
    if (VAL[B[m & 255] & 7] <= vic) return 0;
    if (side == WHITE) return B[to + 15] == 17 || B[to + 17] == 17;
    return B[to - 15] == 9 || B[to - 17] == 9;
}

function order(p, start, end, ttm) {
    var k1m = KILL1[p], k2m = KILL2[p];
    for (var i = start; i < end; i++) {
        var m = MV[i];
        var to = (m >> 8) & 255;
        var cap = B[to];
        if (m == ttm) MS[i] = 1000000000;
        else if (cap) MS[i] = (cap & 7) == 6 ? 2000000000
            : 1000000 + VAL[cap & 7] * 10 - (B[m & 255] & 7);
        else if (m >= 65536) MS[i] = (m >> 20) == 2 ? 1000999
            : (m >> 16) & 15 ? 900000 : HIST[(B[m & 255] << 7) + to];
        else if (m == k1m) MS[i] = 800000;
        else if (m == k2m) MS[i] = 700000;
        else MS[i] = HIST[(B[m & 255] << 7) + to];
    }
}

// Runs the search until this tick has spent limit units; returns 1 once it
// has finished, with its answer in bestmove.
function run(limit) {
    var p = sp, m, v, s, e, d, i, j, sc, f;
    while (unitsnow() < limit) {
        if (mode == ENTER) {
            nodes++;
            if (nodes >= budget && bestmove) { sp = p; stop(); return 1; }
            s = root + p;
            ALPHA0[p] = ALPHA[p];
            if (p > 0) {
                if (hm >= 100) { rv = 0; mode = RET; continue; }
                f = 0;
                for (i = s - 2; i >= s - hm && i >= 0; i -= 2)
                    if (U_K2[i] == k2) { f = 1; break; }
                if (f) { rv = 0; mode = RET; continue; }
                if (p >= MAXPLY || END[p - 1] > LEGALAT - 256) {
                    rv = evaluate(); mode = RET; continue;
                }
            }
            IDX[p] = p == 0 ? 0 : END[p - 1];
            d = DEPTH[p];
            f = d < 0 ? 0 : p == 0 ? incheck() : GIVES[p];
            CHECK[p] = f;
            if (f) { d++; DEPTH[p] = d; }
            if (d <= 0) {
                sc = evaluate();
                if (sc >= BETA[p] || sc + 1100 <= ALPHA[p]) { rv = sc; mode = RET; continue; }
                if (sc > ALPHA[p]) ALPHA[p] = sc;
                BEST[p] = sc; LEGAL[p] = 1; TTMV[p] = 0;
                caps = 1;
                END[p] = gen(IDX[p]);
                caps = 0;
                order(p, IDX[p], END[p], 0);
                ORD[p] = 2;
                mode = NEXT;
                continue;
            }
            e = (k1 & (TTN - 1)) << 2;
            m = 0;
            if (TT[e] == k2) {
                m = TT[e + 1];
                if (p > 0 && (TT[e + 3] >> 2) >= d) {
                    sc = TT[e + 2];
                    if (sc > MATED) sc -= p; else if (sc < -MATED) sc += p;
                    f = TT[e + 3] & 3;
                    if (f == EXACT || (f == LOWER && sc >= BETA[p])
                        || (f == UPPER && sc <= ALPHA[p])) {
                        rv = sc; mode = RET; continue;
                    }
                }
            }
            TTMV[p] = m;
            if (d <= 2 && !CHECK[p]) SEV[p] = evaluate();
            if (p > 0 && NULLOK[p] && !CHECK[p] && d >= 3
                && BETA[p] < MATED && BETA[p] > -MATED
                && npm > 0 && evaluate() >= BETA[p]) {
                makenull(s);
                PATH[p] = 0;
                END[p] = IDX[p];
                ALPHA[p + 1] = -BETA[p]; BETA[p + 1] = 1 - BETA[p];
                DEPTH[p + 1] = d - (d > 6 ? 4 : 3);
                NULLOK[p + 1] = 0;
                GIVES[p + 1] = 0;
                p++;
                continue;
            }
            mode = GEN;
        } else if (mode == GEN) {
            i = IDX[p];
            e = gen(i);
            END[p] = e;
            m = TTMV[p];
            ORD[p] = 3;
            if (m) {
                for (j = i; j < e; j++) if (MV[j] == m) break;
                if (j < e) { MV[j] = MV[i]; MV[i] = m; ORD[p] = 1; }
            }
            BEST[p] = -INF; BESTMV[p] = 0; LEGAL[p] = 0;
            mode = NEXT;
        } else if (mode == NEXT) {
            i = IDX[p]; e = END[p];
            if (i >= e) {
                if (DEPTH[p] > 0) {
                    if (LEGAL[p] == 0) BEST[p] = CHECK[p] ? p - MATE : 0;
                    ttstore(p, DEPTH[p], BEST[p] > ALPHA0[p] ? EXACT : UPPER,
                            BEST[p], BESTMV[p]);
                }
                rv = BEST[p];
                mode = RET;
                continue;
            }
            if (ORD[p] == 1) {
                m = MV[i];
                ORD[p] = 3;
            } else {
                if (ORD[p] == 3) { order(p, i, e, 0); ORD[p] = 2; }
                j = i; sc = MS[i];
                for (f = i + 1; f < e; f++) if (MS[f] > sc) { sc = MS[f]; j = f; }
                m = MV[j];
                if (j != i) { MV[j] = MV[i]; MS[j] = MS[i]; MV[i] = m; }
            }
            IDX[p] = i + 1;
            s = root + p;
            f = m & 255;
            if ((B[(m >> 8) & 255] & 7) == 6) { rv = MATE; mode = RET; continue; }
            if (DEPTH[p] <= 0 && (m >> 16) == 0 && skipcap(m, BEST[p], ALPHA[p])) continue;
            j = CHECK[p] || f == ksq[side >> 4] || (m >> 20) == 2 || pinned(f);
            make(m, s);
            if (j && illegal()) { unmake(m, s); continue; }
            LEGAL[p]++;
            PATH[p] = m;
            d = DEPTH[p];
            GIVES[p + 1] = d > 0 ? givescheck(m) : 0;
            if (d > 0 && d <= 2 && LEGAL[p] > 1 && !CHECK[p] && !GIVES[p + 1]
                && U_CAP[s] == 0 && (m >> 16) == 0 && ALPHA[p] < MATED
                && SEV[p] + FUTILE[d] <= ALPHA[p]) {
                unmake(m, s);
                if (BEST[p] < SEV[p] + FUTILE[d]) BEST[p] = SEV[p] + FUTILE[d];
                continue;
            }
            RED[p] = d >= 3 && LEGAL[p] > 3 && !CHECK[p] && !GIVES[p + 1]
                && U_CAP[s] == 0 && (m >> 16) == 0
                && m != KILL1[p] && m != KILL2[p];
            NARROW[p] = d > 0 && LEGAL[p] > 1 && BETA[p] > ALPHA[p] + 1;
            BETA[p + 1] = -ALPHA[p];
            ALPHA[p + 1] = NARROW[p] ? -ALPHA[p] - 1 : -BETA[p];
            if (RED[p] && LEGAL[p] > 8 && d >= 5) RED[p] = 2;
            DEPTH[p + 1] = d - 1 - RED[p];
            NULLOK[p + 1] = 1;
            p++;
            mode = ENTER;
        } else {
            if (p == 0) {
                done_depth = iter;
                if (LEGAL[0] <= 1 || iter >= MAXDEPTH
                    || bestscore > MATED || bestscore < -MATED) {
                    sp = 0; searching = 0; return 1;
                }
                iter++;
                ALPHA[0] = -INF; BETA[0] = INF; DEPTH[0] = iter;
                mode = ENTER;
                continue;
            }
            p--;
            m = PATH[p];
            s = root + p;
            v = -rv;
            if (m == 0) {
                unmakenull(s);
                if (v >= BETA[p]) { rv = v; continue; }
                mode = GEN;
                continue;
            }
            unmake(m, s);
            if ((RED[p] || NARROW[p]) && v > ALPHA[p] && (RED[p] || v < BETA[p])) {
                make(m, s);
                if (RED[p]) RED[p] = 0;
                else { NARROW[p] = 0; ALPHA[p + 1] = -BETA[p]; }
                DEPTH[p + 1] = DEPTH[p] - 1;
                NULLOK[p + 1] = 1;
                p++;
                mode = ENTER;
                continue;
            }
            mode = NEXT;
            if (v > BEST[p]) {
                BEST[p] = v; BESTMV[p] = m;
                if (p == 0) { bestmove = m; bestscore = v; }
                if (v > ALPHA[p]) {
                    ALPHA[p] = v;
                    if (v >= BETA[p]) {
                        if (DEPTH[p] > 0) {
                            if (B[(m >> 8) & 255] == 0 && ((m >> 16) & 15) == 0 && (m >> 20) != 2) {
                                if (KILL1[p] != m) { KILL2[p] = KILL1[p]; KILL1[p] = m; }
                                f = (B[m & 255] << 7) + ((m >> 8) & 255);
                                HIST[f] += DEPTH[p] * DEPTH[p];
                                if (HIST[f] > 500000) for (j = 0; j < PCSQ; j++) HIST[j] >>= 1;
                            }
                            ttstore(p, DEPTH[p], LOWER, v, m);
                        }
                        rv = v;
                        mode = RET;
                    }
                }
            }
        }
    }
    sp = p;
    return 0;
}

// Game moves. GAME[g] is the move made from game ply g.
var GAME = new Int32Array(SLOTS - MAXPLY - 2);

function gamemake(m) {
    make(m, root);
    GAME[root] = m;
    root++;
}

function gameunmake() {
    root--;
    unmake(GAME[root], root);
}

// The legal moves into out, an Int32Array; returns how many. Not while a
// search is under way: the board then holds the search's path.
var LEGALAT = 3840;

function legal(out) {
    var n = gen(LEGALAT), k = 0;
    for (var i = LEGALAT; i < n; i++) {
        var m = MV[i];
        make(m, root);
        if (!illegal()) out[k++] = m;
        unmake(m, root);
    }
    return k;
}

var FILES = "abcdefgh", RANKS = "12345678", PROMO = "  nbrq";

function sqstr(sq) {
    return FILES[sq & 7] + RANKS[(sq >> 4) - 3];
}

function movestr(m) {
    var t = sqstr(m & 255) + sqstr((m >> 8) & 255), pr = (m >> 16) & 15;
    if (pr) t = t + PROMO[pr];
    return t;
}

var LEGALS = new Int32Array(256);

// The legal move written as t ("e2e4", "e7e8q"), or 0.
function parsemove(t) {
    var n = legal(LEGALS);
    for (var i = 0; i < n; i++) if (movestr(LEGALS[i]) == t) return LEGALS[i];
    return 0;
}
