cmake_minimum_required(VERSION 3.24)

project(
    reposneaker_code_engine
    VERSION 0.1.0
    DESCRIPTION "Platform-independent C++20 code intelligence engine core library"
    LANGUAGES C CXX
)

option(CODE_ENGINE_BUILD_CLI "Build the code_engine_cli demo executable" ON)
option(CODE_ENGINE_BUILD_TESTS "Build code_engine unit tests" ON)
include(FetchContent)
FetchContent_Declare(tree_sitter_source GIT_REPOSITORY https://github.com/tree-sitter/tree-sitter.git GIT_TAG v0.25.10 GIT_SHALLOW TRUE)
FetchContent_Declare(tree_sitter_cpp_source GIT_REPOSITORY https://github.com/tree-sitter/tree-sitter-cpp.git GIT_TAG v0.23.4 GIT_SHALLOW TRUE)
FetchContent_GetProperties(tree_sitter_source)
if(NOT tree_sitter_source_POPULATED)
    FetchContent_Populate(tree_sitter_source)
endif()
FetchContent_GetProperties(tree_sitter_cpp_source)
if(NOT tree_sitter_cpp_source_POPULATED)
    FetchContent_Populate(tree_sitter_cpp_source)
endif()
add_library(tree_sitter_runtime STATIC ${tree_sitter_source_SOURCE_DIR}/lib/src/lib.c)
target_include_directories(tree_sitter_runtime PUBLIC ${tree_sitter_source_SOURCE_DIR}/lib/include)
add_library(tree_sitter_cpp STATIC ${tree_sitter_cpp_source_SOURCE_DIR}/src/parser.c ${tree_sitter_cpp_source_SOURCE_DIR}/src/scanner.c)
target_include_directories(tree_sitter_cpp PRIVATE ${tree_sitter_source_SOURCE_DIR}/lib/include ${tree_sitter_cpp_source_SOURCE_DIR}/src)
target_link_libraries(tree_sitter_cpp PUBLIC tree_sitter_runtime)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Core static library (must not contain main()).
add_library(code_engine STATIC
    src/engine.cpp
)
target_link_libraries(code_engine PUBLIC tree_sitter_cpp)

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
