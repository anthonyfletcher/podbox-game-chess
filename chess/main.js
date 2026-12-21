// Chess: the player against the engine in chess.js.
//
// Parts: the game (a new game, moves, the end, taking back); the player's
// turn (a piece, then a square, chosen with the wheel; the engine pondering
// meanwhile); the engine's turn (the book, then the search, a slice a
// tick); move text; drawing.
//
// Mid-search chess.B holds the line under search, not the game, and so do
// chess.side and everything read from the board. So the screen draws from
// DISP, a copy taken between searches, and the player's legal moves and
// check are worked out before any pondering starts.

var START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
var WHITE = 8, BLACK = 16;
var SQ = 13, TOP = 8, PX = 107;     // square size, board top, panel left

var PLAYER = 0, ENGINE = 1, OVER = 2;
var state = PLAYER;
var started = 0;
var human = WHITE;
var games = 0;                      // games begun, for Take Turns

var DISP = new Uint8Array(208);     // the board as shown
var GDISP = new Uint8Array(208);    // the board after the pondered guess
var LEG = new Int32Array(256);      // the mover's legal moves
var nleg = 0;
var CAND = new Int32Array(64);      // the squares the wheel steps through
var ncand = 0, cur = 0;
var picked = -1;                    // the chosen piece's square, or -1
var lastsq = -1;                    // the last piece chosen, to start on again
var lastfrom = -1, lastto = -1;
var checked = 0;                    // the side to move is in check
var tomove = WHITE;                 // the side to move in the game
var guess = 0, guesscheck = 0, pondering = 0;
var bookmove = 0, delay = 0;
var slice = 20000;                  // search units a tick, kept just under late
var dirty = 1;
var why = "", outcome = "";         // how the game ended
var WIN = "You win", LOSE = "You lose", DRAW = "Draw";
// The moves as shown, SAN[0 .. nsan). Made full-size once: an array that
// grows needs a bigger block each time, which a long game's scattered
// strings leave none of.
var SAN = [];
var nsan = 0;
var NUMS = [];                      // "1" to "320", made once for the log
var ROWS = 8;                       // full moves the log shows at once
var inlog = 0;                      // the wheel scrolls the log, not the board
var logtop = 0;                     // the first full move the log shows
var ACHS = [ACH.level1, ACH.level2, ACH.level3, ACH.level4,
            ACH.level5, ACH.level6, ACH.level7, ACH.level8];

function init() {
    chess.tables();
    book.load();
    for (var i = 0; i < 640; i++) SAN.push("");
    for (i = 1; i <= 320; i++) NUMS.push("" + i);
    menuitem(1, "New game", asknew);
    menuitem(2, "Take back", takeback);
    font(FONT.WORLD);
}

// The game.

function newgame() {
    stopsearch();
    chess.setfen(START);
    chess.root = 0;
    book.reset();
    var s = opt.get(OPT.side);
    human = s == 0 ? WHITE : s == 1 ? BLACK : games % 2 == 0 ? WHITE : BLACK;
    games++;
    nsan = 0;
    lastfrom = -1; lastto = -1; lastsq = -1;
    snapshot();
    beginturn();
}

function asknew() {
    if (state == OVER || ui.confirm("Start a new game?")) newgame();
}

// Takes back to the player's last turn.
function takeback() {
    stopsearch();
    if (chess.root == 0) return;
    do {
        chess.gameunmake();
        nsan--;
    } while (chess.root > 0 && chess.side != human);
    book.cut(chess.root);
    lastfrom = -1; lastto = -1;
    if (chess.root > 0) {
        var m = chess.GAME[chess.root - 1];
        lastfrom = m & 255; lastto = (m >> 8) & 255;
    }
    snapshot();
    beginturn();
}

// Ends any search, and takes back a pondered guess.
function stopsearch() {
    if (chess.searching) chess.stop();
    if (pondering) { chess.gameunmake(); pondering = 0; }
    delay = 0;
}

function snapshot() {
    copy(DISP, 0, chess.B, 0, 208);
    dirty = 1;
}

// With the board at the game, no search under way: the next turn.
function beginturn() {
    nleg = chess.legal(LEG);
    checked = chess.incheck();
    tomove = chess.side;
    dirty = 1;
    if (ended()) return;
    if (chess.side == human) {
        state = PLAYER;
        picked = -1;
        pieces();
        ponder();
    } else {
        state = ENGINE;
        var b = book.pick();
        bookmove = 0;
        for (var i = 0; b >= 0 && i < nleg; i++)
            if (book.code(LEG[i]) == b && (LEG[i] >> 16) == 0) bookmove = LEG[i];
        if (bookmove) delay = 20;
        else chess.think(chess.LEVELS[opt.get(OPT.level)]);
    }
}

// Whether the game is over, and if so how.
function ended() {
    why = "";
    if (nleg == 0) {
        if (checked) {
            why = "Checkmate";
            outcome = chess.side == human ? LOSE : WIN;
            if (nsan) SAN[nsan - 1] = SAN[nsan - 1].substring(0, SAN[nsan - 1].length - 1) + "#";
        } else { why = "Stalemate"; outcome = DRAW; }
    } else if (chess.hm >= 100) { why = "50-move rule"; outcome = DRAW; }
    else if (repeated()) { why = "Repetition"; outcome = DRAW; }
    else if (bare()) { why = "No mating force"; outcome = DRAW; }
    if (why == "") return 0;
    state = OVER;
    var lv = opt.get(OPT.level), slot = lv * 3;
    if (outcome == WIN) { ach.earn(ACHS[lv]); dset(slot, dget(slot) + 1); }
    else if (outcome == DRAW) dset(slot + 1, dget(slot + 1) + 1);
    else dset(slot + 2, dget(slot + 2) + 1);
    return 1;
}

// The third time the same position comes round with the same side to move.
function repeated() {
    var n = 0, r = chess.root;
    for (var i = r - 2; i >= 0 && i >= r - chess.hm; i -= 2)
        if (chess.U_K2[i] == chess.k2) n++;
    return n >= 2;
}

// Neither side can mate: kings alone, or with one knight or bishop.
function bare() {
    var minors = 0;
    for (var sq = 48; sq < 168; sq++) {
        var t = DISP[sq] & 7;
        if (DISP[sq] == 24 || t == 0 || t == 6) continue;
        if (t == 1 || t == 4 || t == 5) return 0;
        minors++;
    }
    return minors <= 1;
}

// The player's turn.

// Reading order on the screen: 0 top left, 63 bottom right.
function reading(sq) {
    var r = (sq >> 4) - 3, f = sq & 7;
    return human == WHITE ? (7 - r) * 8 + f : r * 8 + 7 - f;
}

function square(k) {
    var row = k >> 3, col = k & 7;
    return human == WHITE ? (7 - row + 3) * 16 + col : (row + 3) * 16 + 7 - col;
}

// The pieces that can move, in reading order.
function pieces() {
    ncand = 0; cur = 0;
    for (var k = 0; k < 64; k++) {
        var sq = square(k);
        for (var i = 0; i < nleg; i++) {
            if ((LEG[i] & 255) == sq) {
                if (sq == lastsq) cur = ncand;
                CAND[ncand++] = sq;
                break;
            }
        }
    }
}

// The squares the picked piece can go to, in reading order.
function targets() {
    ncand = 0; cur = 0;
    for (var k = 0; k < 64; k++) {
        var sq = square(k);
        for (var i = 0; i < nleg; i++) {
            if ((LEG[i] & 255) == picked && ((LEG[i] >> 8) & 255) == sq) {
                CAND[ncand++] = sq;
                break;
            }
        }
    }
}

// Starts the engine on its reply to the move it expects.
function ponder() {
    pondering = 0; guess = 0;
    if (!opt.get(OPT.ponder)) return;
    var g = chess.ttmove();
    if (g == 0 || LEG.indexOf(g) < 0 || LEG.indexOf(g) >= nleg) return;
    guess = g;
    chess.gamemake(g);
    guesscheck = chess.incheck();
    copy(GDISP, 0, chess.B, 0, 208);
    chess.think(chess.LEVELS[opt.get(OPT.level)]);
    pondering = 1;
}

function playerinput() {
    var st = wheelsteps();
    if (st != 0 && ncand > 1) {
        cur = (cur + st) % ncand;
        if (cur < 0) cur += ncand;
        click();
        dirty = 1;
    }
    if (btnp(0) && picked >= 0) {
        lastsq = picked;
        picked = -1;
        pieces();
        dirty = 1;
    }
    if (!btnp(4) || ncand == 0) return;
    if (picked < 0) {
        picked = CAND[cur];
        lastsq = picked;
        targets();
        dirty = 1;
        return;
    }
    var to = CAND[cur], m = 0, n = 0, i;
    for (i = 0; i < nleg; i++)
        if ((LEG[i] & 255) == picked && ((LEG[i] >> 8) & 255) == to) { m = LEG[i]; n++; }
    if (n > 1) {
        var c = ui.choose("Promote to", ["Queen", "Rook", "Bishop", "Knight"], 0);
        if (c < 0) return;
        for (i = 0; i < nleg; i++)
            if ((LEG[i] & 255) == picked && ((LEG[i] >> 8) & 255) == to
                && ((LEG[i] >> 16) & 15) == 5 - c) m = LEG[i];
    }
    playermove(m);
}

function playermove(m) {
    var s = san(m);
    note(m, s);
    if (pondering && m == guess) {
        pondering = 0;
        SAN[nsan - 1] = s + (guesscheck ? "+" : "");
        checked = guesscheck;
        tomove = human ^ 24;
        copy(DISP, 0, GDISP, 0, 208);
        dirty = 1;
        state = ENGINE;
        return;
    }
    stopsearch();
    chess.gamemake(m);
    if (chess.incheck()) SAN[nsan - 1] = s + "+";
    snapshot();
    beginturn();
}

function note(m, s) {
    SAN[nsan++] = s;
    book.record(m);
    lastfrom = m & 255; lastto = (m >> 8) & 255;
    picked = -1;
}

// The engine's turn.

function engineturn() {
    if (delay > 0) {
        if (--delay == 0) enginemove(bookmove);
        return;
    }
    if (chess.searching) {
        if (!chess.run(slice)) return;
    }
    nleg = chess.legal(LEG);
    checked = chess.incheck();
    tomove = chess.side;
    if (ended()) { dirty = 1; return; }
    enginemove(chess.bestmove);
}

function enginemove(m) {
    var at = LEG.indexOf(m);
    if (at < 0 || at >= nleg) m = LEG[0];
    var s = san(m);
    note(m, s);
    chess.gamemake(m);
    if (chess.incheck()) SAN[nsan - 1] = s + "+";
    snapshot();
    beginturn();
}

function update() {
    if (!started) { started = 1; newgame(); }
    if (resumed()) dirty = 1;
    if (skipped() > 0) slice = max(6000, slice - (slice >> 2));
    else slice = min(150000, slice + 1000);
    if (state == PLAYER && pondering && chess.searching) chess.run(slice);
    if (inlog) loginput();
    else if (btnp(1)) { inlog = 1; logtop = lastpage(); dirty = 1; }
    else if (state == PLAYER) playerinput();
    else if (state == OVER && btnp(4)) newgame();
    if (state == ENGINE) engineturn();
}

// The log's first row when it shows the latest moves.
function lastpage() {
    return max(0, ((nsan + 1) >> 1) - ROWS);
}

// In the log: the wheel scrolls it; Next, Prev or Select go back to the board.
function loginput() {
    var st = wheelsteps();
    if (st != 0) {
        var top = mid(0, logtop + st, lastpage());
        if (top != logtop) { logtop = top; click(); dirty = 1; }
    }
    if (btnp(0) || btnp(1) || btnp(4)) { inlog = 0; dirty = 1; }
}

// Move text: short algebraic, without the check mark, which the caller adds.

var LETTER = "  NBRQK";

// The shadow a piece casts on a square of each colour, by palette number.
var SHADOW = [0, 0, 0, 23, 24, 0, 0, 0, 25, 26, 0, 27, 28];

function san(m) {
    var from = m & 255, to = (m >> 8) & 255, flag = m >> 20, pr = (m >> 16) & 15;
    if (flag == 3) return to > from ? "O-O" : "O-O-O";
    var t = DISP[from] & 7, cap = DISP[to] != 0 || flag == 2, s = "";
    if (t == 1) {
        if (cap) s = chess.FILES[from & 7];
    } else {
        s = LETTER[t];
        var file = 0, rank = 0, other = 0;
        for (var i = 0; i < nleg; i++) {
            var f2 = LEG[i] & 255;
            if (f2 == from || ((LEG[i] >> 8) & 255) != to || (DISP[f2] & 7) != t) continue;
            other = 1;
            if ((f2 & 7) == (from & 7)) file = 1;
            if ((f2 >> 4) == (from >> 4)) rank = 1;
        }
        if (other) {
            if (!file) s = s + chess.FILES[from & 7];
            else if (!rank) s = s + chess.RANKS[(from >> 4) - 3];
            else s = s + chess.sqstr(from);
        }
    }
    if (cap) s = s + "x";
    s = s + chess.sqstr(to);
    if (pr) s = s + "=" + LETTER[pr];
    return s;
}

// Drawing. The board is redrawn when something on it changes; while the
// engine thinks only the progress bar moves.

function sqx(sq) { return (reading(sq) & 7) * SQ; }
function sqy(sq) { return TOP + (reading(sq) >> 3) * SQ; }

function draw() {
    if (dirty) { drawall(); dirty = 0; }
    else if (state == ENGINE && delay == 0) progress();
}

function drawall() {
    cls(5);
    var sq, x, y, light, c;
    for (var k = 0; k < 64; k++) {
        sq = square(k);
        x = (k & 7) * SQ; y = TOP + (k >> 3) * SQ;
        light = ((sq >> 4) + sq) % 2 == 0;
        c = light ? 3 : 4;
        if (sq == lastfrom || sq == lastto) c = light ? 8 : 9;
        if (sq == picked) c = 11;
        if (checked && state != OVER || why == "Checkmate") {
            if ((DISP[sq] & 7) == 6 && (DISP[sq] & 24) == tomove) c = 12;
        }
        rectfill(x, y, x + SQ - 1, y + SQ - 1, c);
        var p = DISP[sq];
        if (p && p != 24) {
            ovalfill(x + 2, y + 9, x + 12, y + 12, SHADOW[c]);
            if (p & BLACK) { pal(2, 17); pal(16, 18); pal(19, 21); pal(20, 22); }
            sspr(((p & 7) - 1) * 16, 0, 12, 12, x, y);
            pal();
        }
    }
    if (state == PLAYER && ncand > 0 && !inlog) {
        if (picked >= 0) {
            for (var i = 0; i < ncand; i++)
                if (DISP[CAND[i]] == 0) circfill(sqx(CAND[i]) + 6, sqy(CAND[i]) + 6, 1, 10);
        }
        x = sqx(CAND[cur]); y = sqy(CAND[cur]);
        rect(x, y, x + SQ - 1, y + SQ - 1, 10);
        rect(x + 1, y + 1, x + SQ - 2, y + SQ - 2, 10);
    }
    panel();
}

// The panel, in FONT.WORLD as everything is: the state of play, the moves in two columns as a score sheet
// has them, and the level.
function panel() {
    if (state == PLAYER) {
        var y = checked ? 2 : 7;
        print(picked < 0 ? "Your move" : "Move where?", PX, y, 7);
        if (checked) print("Check", PX, 13, 12);
    } else if (state == ENGINE) {
        print(delay > 0 ? "Book move" : "Thinking", PX, 4, 7);
        progress();
    } else {
        print(why, PX, 2, 7);
        print(outcome, PX, 13, outcome == WIN ? 14 : outcome == LOSE ? 12 : 7);
    }
    line(PX, 26, 159, 26, 13);
    moves();
    line(PX, 110, 159, 110, 13);
    print(inlog ? "Next: board" : state == OVER ? "Select: new"
          : "Level " + (opt.get(OPT.level) + 1), PX, 110, inlog ? 10 : 6);
}

// The log: full moves numbered, white's and black's in aligned columns
// (a black move too long for its column is pulled left to fit), the
// latest picked out. It follows the game unless the player is in it,
// when it shows from logtop with a scroll bar beside it.
function moves() {
    var full = (nsan + 1) >> 1;
    var first = inlog ? logtop : max(0, full - ROWS);
    var last = min(full, first + ROWS), n, nw = 0, ww = 0;
    for (n = first; n < last; n++) {
        nw = max(nw, textw(NUMS[n]));
        ww = max(ww, textw(SAN[2 * n]));
    }
    var wx = PX + nw + 3, bx = wx + ww + 3;
    for (n = first; n < last; n++) {
        var y = 28 + (n - first) * 10, w = 2 * n, b = w + 1;
        print(NUMS[n], PX + nw - textw(NUMS[n]), y, 6);
        print(SAN[w], wx, y, w == nsan - 1 ? 11 : 7);
        if (b < nsan)
            print(SAN[b], max(wx + textw(SAN[w]) + 2, min(bx, 160 - textw(SAN[b]))), y,
                  b == nsan - 1 ? 11 : 7);
    }
    if (inlog) {
        line(PX - 2, 27, PX - 2, 109, 10);
        if (full > ROWS) {
            var h = max(4, 80 * ROWS / full), top = 28 + (80 - h) * logtop / (full - ROWS);
            rectfill(159, top, 159, top + h - 1, 10);
        }
    }
}

// The search's share of its budget, as a bar under Thinking.
function progress() {
    var w = 158 - PX;
    var f = chess.budget > 0 ? min(w, chess.nodes * w / chess.budget) : 0;
    rectfill(PX, 18, 158, 20, 13);
    if (f > 0) rectfill(PX, 18, PX + f, 20, 14);
}
