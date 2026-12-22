cmake_minimum_required(VERSION 3.24)

project(
    reposneaker_code_engine
    VERSION 0.1.0
    DESCRIPTION "Platform-independent C++20 code intelligence engine core library"
    LANGUAGES CXX
)

option(CODE_ENGINE_BUILD_CLI "Build the code_engine_cli demo executable" ON)
option(CODE_ENGINE_BUILD_TESTS "Build code_engine unit tests" ON)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Core static library (must not contain main()).
add_library(code_engine STATIC
    src/engine.cpp
)

target_include_directories(code_engine
    PUBLIC
        $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>
        $<INSTALL_INTERFACE:include>
)

target_compile_features(code_engine PUBLIC cxx_std_20)

function(code_engine_apply_warnings target_name)
    if(MSVC)
        target_compile_options(${target_name} PRIVATE /W4 /permissive- /utf-8 /EHsc)
    else()
        target_compile_options(${target_name} PRIVATE -Wall -Wextra -Wpedantic)
    endif()
endfunction()

code_engine_apply_warnings(code_engine)

# Standalone CLI executable linking against the static library.
if(CODE_ENGINE_BUILD_CLI)
    add_executable(code_engine_cli
        src/cli/main.cpp
    )
    target_link_libraries(code_engine_cli PRIVATE code_engine)
    code_engine_apply_warnings(code_engine_cli)
endif()

# Unit test target registered with CTest.
# Phase 0 uses a zero-network test driver; GoogleTest integration is planned for Phase 1.
if(CODE_ENGINE_BUILD_TESTS)
    include(CTest)
    if(BUILD_TESTING)
        add_executable(code_engine_tests
            tests/engine_test.cpp
        )
        target_link_libraries(code_engine_tests PRIVATE code_engine)
        code_engine_apply_warnings(code_engine_tests)
        add_test(NAME code_engine_metadata COMMAND code_engine_tests)
    endif()
endif()
