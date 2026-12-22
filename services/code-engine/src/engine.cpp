#include "code_engine/engine.hpp"

namespace code_engine {

namespace {

constexpr EngineInfo kEngineInfo{
    "RepoSneaker Code Engine",
    "0.1.0",
    0,
    1,
    0,
};

constexpr std::string_view kEngineBanner = "RepoSneaker Code Engine v0.1.0";

} // namespace

EngineInfo get_engine_info() noexcept {
    return kEngineInfo;
}

std::string_view get_engine_banner() noexcept {
    return kEngineBanner;
}

} // namespace code_engine
