#include "code_engine/engine.hpp"

#include <iostream>
#include <string_view>

namespace {

int expect(bool condition, std::string_view message) {
    if (!condition) {
        std::cerr << "FAIL: " << message << '\n';
        return 1;
    }
    return 0;
}

} // namespace

int main() {
    const auto info = code_engine::get_engine_info();
    int failures = 0;

    failures += expect(!info.name.empty(), "engine name must not be empty");
    failures += expect(info.name == "RepoSneaker Code Engine", "unexpected engine name");
    failures += expect(info.version == "0.1.0", "unexpected engine version");
    failures += expect(info.major == 0 && info.minor == 1 && info.patch == 0,
                       "semantic version tuple mismatch");
    failures += expect(code_engine::get_engine_banner() == "RepoSneaker Code Engine v0.1.0",
                       "unexpected engine banner");

    if (failures > 0) {
        return 1;
    }

    std::cout << "PASS: code_engine metadata tests\n";
    return 0;
}
