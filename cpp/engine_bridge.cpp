// Small C++ launcher for a locally installed Stockfish UCI engine.
// Usage: engine_bridge "<FEN>" [path-to-stockfish]
// The Node server currently launches Stockfish directly; this companion is
// included to demonstrate how a C++ process can wrap the UCI engine.
#include <cstdio>
#include <cctype>
#include <cstdlib>
#include <iostream>
#include <string>

#ifdef _WIN32
  #define POPEN _popen
  #define PCLOSE _pclose
#else
  #define POPEN popen
  #define PCLOSE pclose
#endif

int main(int argc, char** argv) {
    if (argc < 2) {
        std::cerr << "Usage: engine_bridge \"<FEN>\" [stockfish-command]\n";
        return 2;
    }
    const std::string fen = argv[1];
    const std::string engine = argc >= 3 ? argv[2] : "stockfish";
    // FEN is restricted to the normal FEN character set before placing it in a shell command.
    for (char c : fen) {
        if (!(std::isalnum(static_cast<unsigned char>(c)) || c == '/' || c == '-' || c == '_' || c == ' ')) {
            std::cerr << "Invalid FEN characters.\n";
            return 2;
        }
    }
#ifdef _WIN32
    const std::string command = "(echo uci& echo isready& echo position fen " + fen + "& echo go depth 12) | " + engine;
#else
    const std::string command = "(printf 'uci\\nisready\\nposition fen " + fen + "\\ngo depth 12\\n'; sleep 5) | " + engine;
#endif
    FILE* pipe = POPEN(command.c_str(), "r");
    if (!pipe) { std::cerr << "Could not start Stockfish.\n"; return 1; }
    char buffer[512];
    std::string output;
    while (std::fgets(buffer, sizeof(buffer), pipe)) {
        output += buffer;
        const auto at = output.find("bestmove ");
        if (at != std::string::npos) {
            std::cout << output.substr(at + 9, 5) << '\n';
            PCLOSE(pipe);
            return 0;
        }
    }
    PCLOSE(pipe);
    std::cerr << "Stockfish did not return a best move.\n";
    return 1;
}
