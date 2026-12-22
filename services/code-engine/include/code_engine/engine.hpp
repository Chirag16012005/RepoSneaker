#pragma once

#include <string_view>

namespace code_engine {

struct EngineInfo {
    std::string_view name;
    std::string_view version;
    int major;
    int minor;
    int patch;
};

/// Returns immutable metadata identifying this build of the code intelligence engine.
[[nodiscard]] EngineInfo get_engine_info() noexcept;

/// Returns a human-readable banner string containing the engine name and version.
[[nodiscard]] std::string_view get_engine_banner() noexcept;

} // namespace code_engine
