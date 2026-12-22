#include "code_engine/engine.hpp"

#include <iostream>

int main() {
    const auto info = code_engine::get_engine_info();
    std::cout << info.name << " v" << info.version << '\n';
    return 0;
}
