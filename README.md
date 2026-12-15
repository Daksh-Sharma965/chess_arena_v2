# Chess Arena — version 2

A beginner-friendly chess web app with:
- Local two-player chess, legal move validation, castling, en passant and promotion.
- Optional Stockfish computer opponent (server-side engine required).
- Player registration and sign-in with hashed passwords.
- SQLite game-history storage.
- Private online rooms using Socket.IO (two players share a room code).
- Responsive layout, move list, undo and board flip.

## Requirements
- Node.js 18 or newer and npm.
- For computer play: install Stockfish and make the `stockfish` command available on PATH, or set `STOCKFISH_PATH` to its executable.
- For the optional C++ helper: a C++17 compiler such as g++.

## Run locally
1. Extract this folder.
2. Open a terminal in `chess_arena_v2`.
3. Run `npm install`.
4. Run `npm start`.
5. Open http://localhost:3000.

To use a custom Stockfish path:
- macOS/Linux: `STOCKFISH_PATH=/path/to/stockfish npm start`
- Windows PowerShell: `$env:STOCKFISH_PATH='C:\path\to\stockfish.exe'; npm start`

## C++ helper (optional)
Compile with `npm run build:cpp` (requires g++). Example:
`./cpp/engine_bridge "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"`

The main server currently starts Stockfish directly for its AI endpoint. The C++ helper is included as an optional UCI integration example and can be used as a starting point for a native engine service.

## Online play
Both players need accounts on the same running server. One player selects Online → Create a room and shares the six-character room code. The second player selects Online and joins with that code. Rooms are in-memory and disappear after both players disconnect; persistent accounts and saved game records are stored in `data/chess-arena.sqlite`.

## Before public deployment
Set a long random `JWT_SECRET`, configure HTTPS, use a persistent disk for the SQLite database, and run behind a production process manager. For a public multi-instance deployment, move rooms to a shared Socket.IO adapter/Redis and use a managed database. Add rate limiting, password reset and email verification before opening registrations publicly.

## Notes
- The browser loads chess.js from jsDelivr, so an internet connection is needed when opening the app.
- Stockfish is not bundled; install it separately to enable the AI mode.
- Online rooms work between users connected to the same deployed server. This package is a local runnable project, not a hosted public website.


## Updated deployment notes (Stockfish + board sizing)

- The board now uses an explicit 8-by-8 CSS grid with equal-sized rows and columns.
- The computer opponent uses the `stockfish` npm package (`lite-single` WebAssembly build). No system-level Stockfish executable or `STOCKFISH_PATH` environment variable is required.
- The computer opponent plays Black after the human plays White. Select Beginner, Intermediate or Advanced before starting.
- Deploy the updated project to Render with the existing build command left blank and start command `npm start`. Make sure Render installs dependencies from `package.json` (normal Node web service behaviour).
- Stockfish.js is distributed under GPL-3.0; retain its license notices and review the license obligations if redistributing the project.
