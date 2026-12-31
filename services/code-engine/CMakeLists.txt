cmake_minimum_required(VERSION 3.24)

project(
    reposneaker_code_engine
    VERSION 0.1.0
    DESCRIPTION "Platform-independent C++20 code intelligence engine core library"
    LANGUAGES C CXX
)

option(CODE_ENGINE_BUILD_CLI "Build the code_engine_cli executable" ON)
option(CODE_ENGINE_BUILD_TESTS "Build code_engine unit tests" ON)

include(FetchContent)

FetchContent_Declare(
    tree_sitter_source
    GIT_REPOSITORY https://github.com/tree-sitter/tree-sitter.git
    GIT_TAG v0.25.10
    GIT_SHALLOW TRUE
)
FetchContent_Declare(
    tree_sitter_c_source
    GIT_REPOSITORY https://github.com/tree-sitter/tree-sitter-c.git
    GIT_TAG v0.23.4
    GIT_SHALLOW TRUE
)
FetchContent_Declare(
    tree_sitter_cpp_source
    GIT_REPOSITORY https://github.com/tree-sitter/tree-sitter-cpp.git
    GIT_TAG v0.23.4
    GIT_SHALLOW TRUE
)
FetchContent_Declare(
    tree_sitter_python_source
    GIT_REPOSITORY https://github.com/tree-sitter/tree-sitter-python.git
    GIT_TAG v0.23.6
    GIT_SHALLOW TRUE
)
FetchContent_Declare(
    tree_sitter_js_source
    GIT_REPOSITORY https://github.com/tree-sitter/tree-sitter-javascript.git
    GIT_TAG v0.23.1
    GIT_SHALLOW TRUE
)
FetchContent_Declare(
    tree_sitter_ts_source
    GIT_REPOSITORY https://github.com/tree-sitter/tree-sitter-typescript.git
    GIT_TAG v0.23.2
    GIT_SHALLOW TRUE
)

foreach(dep IN ITEMS
    tree_sitter_source
    tree_sitter_c_source
    tree_sitter_cpp_source
    tree_sitter_python_source
    tree_sitter_js_source
    tree_sitter_ts_source
)
    FetchContent_GetProperties(${dep})
    if(NOT ${dep}_POPULATED)
        FetchContent_Populate(${dep})
    endif()
endforeach()

add_library(tree_sitter_runtime STATIC
    ${tree_sitter_source_SOURCE_DIR}/lib/src/lib.c
)
target_include_directories(tree_sitter_runtime
    PUBLIC
        ${tree_sitter_source_SOURCE_DIR}/lib/include
    PRIVATE
        ${tree_sitter_source_SOURCE_DIR}/lib/src
)
set_target_properties(tree_sitter_runtime PROPERTIES POSITION_INDEPENDENT_CODE ON)

add_library(tree_sitter_grammars STATIC
    ${tree_sitter_c_source_SOURCE_DIR}/src/parser.c
    ${tree_sitter_cpp_source_SOURCE_DIR}/src/parser.c
    ${tree_sitter_cpp_source_SOURCE_DIR}/src/scanner.c
    ${tree_sitter_python_source_SOURCE_DIR}/src/parser.c
    ${tree_sitter_python_source_SOURCE_DIR}/src/scanner.c
    ${tree_sitter_js_source_SOURCE_DIR}/src/parser.c
    ${tree_sitter_js_source_SOURCE_DIR}/src/scanner.c
    ${tree_sitter_ts_source_SOURCE_DIR}/typescript/src/parser.c
    ${tree_sitter_ts_source_SOURCE_DIR}/typescript/src/scanner.c
    ${tree_sitter_ts_source_SOURCE_DIR}/tsx/src/parser.c
    ${tree_sitter_ts_source_SOURCE_DIR}/tsx/src/scanner.c
)
target_include_directories(tree_sitter_grammars PRIVATE
    ${tree_sitter_source_SOURCE_DIR}/lib/include
    ${tree_sitter_c_source_SOURCE_DIR}/src
    ${tree_sitter_cpp_source_SOURCE_DIR}/src
    ${tree_sitter_python_source_SOURCE_DIR}/src
    ${tree_sitter_js_source_SOURCE_DIR}/src
    ${tree_sitter_ts_source_SOURCE_DIR}/typescript/src
    ${tree_sitter_ts_source_SOURCE_DIR}/tsx/src
)
target_link_libraries(tree_sitter_grammars PUBLIC tree_sitter_runtime)
set_target_properties(tree_sitter_grammars PROPERTIES POSITION_INDEPENDENT_CODE ON)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Core static library (must not contain main()).
add_library(code_engine STATIC
    src/engine.cpp
    src/parser/parser.cpp
    src/chunker/chunker.cpp
    src/resolver/resolver.cpp
    src/callgraph/callgraph.cpp
)
target_link_libraries(code_engine PUBLIC tree_sitter_grammars)
set_target_properties(code_engine PROPERTIES POSITION_INDEPENDENT_CODE ON)

target_include_directories(code_engine
    PUBLIC
        $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>
        $<INSTALL_INTERFACE:include>
    PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR}/src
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

if(CODE_ENGINE_BUILD_CLI)
    add_executable(code_engine_cli
        src/cli/main.cpp
    )
    target_link_libraries(code_engine_cli PRIVATE code_engine)
    code_engine_apply_warnings(code_engine_cli)
endif()

if(CODE_ENGINE_BUILD_TESTS)
    include(CTest)
    if(BUILD_TESTING)
        add_executable(code_engine_tests
            tests/engine_test.cpp
        )
        target_link_libraries(code_engine_tests PRIVATE code_engine)
        code_engine_apply_warnings(code_engine_tests)
        add_test(NAME code_engine_suite COMMAND code_engine_tests)
    endif()
endif()
