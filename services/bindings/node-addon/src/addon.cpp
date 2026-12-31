#include <napi.h>

#include "code_engine/analysis.hpp"
#include "code_engine/engine.hpp"

#include <exception>
#include <filesystem>
#include <string>
#include <vector>

namespace {

Napi::Object location_to_js(Napi::Env env, const code_engine::SourceLocation& loc) {
    Napi::Object obj = Napi::Object::New(env);
    obj.Set("line", Napi::Number::New(env, loc.line));
    obj.Set("column", Napi::Number::New(env, loc.column));
    obj.Set("byteOffset", Napi::Number::New(env, loc.byte_offset));
    return obj;
}

Napi::Object parse_result_to_js(Napi::Env env, const code_engine::ParseResult& r) {
    Napi::Object obj = Napi::Object::New(env);
    obj.Set("path", Napi::String::New(env, r.path));
    obj.Set("language", Napi::String::New(env, r.language));
    obj.Set("hasErrors", Napi::Boolean::New(env, r.has_errors));
    obj.Set("byteSize", Napi::Number::New(env, static_cast<double>(r.byte_size)));
    obj.Set("lineCount", Napi::Number::New(env, r.line_count));
    obj.Set("contentSha256", Napi::String::New(env, r.content_sha256));

    Napi::Array symbols = Napi::Array::New(env, r.symbols.size());
    for (std::size_t i = 0; i < r.symbols.size(); ++i) {
        const auto& s = r.symbols[i];
        Napi::Object so = Napi::Object::New(env);
        so.Set("id", Napi::String::New(env, s.id));
        so.Set("scope", Napi::String::New(env, s.scope));
        so.Set("name", Napi::String::New(env, s.name));
        so.Set("qualifiedName", Napi::String::New(env, s.qualified_name));
        so.Set("kind", Napi::String::New(env, std::string(code_engine::to_string(s.kind))));
        so.Set("signature", Napi::String::New(env, s.signature));
        so.Set("start", location_to_js(env, s.start));
        so.Set("end", location_to_js(env, s.end));
        symbols.Set(i, so);
    }
    obj.Set("symbols", symbols);

    Napi::Array refs = Napi::Array::New(env, r.references.size());
    for (std::size_t i = 0; i < r.references.size(); ++i) {
        const auto& rf = r.references[i];
        Napi::Object ro = Napi::Object::New(env);
        ro.Set("text", Napi::String::New(env, rf.text));
        ro.Set("kind", Napi::String::New(env, rf.kind));
        ro.Set("start", location_to_js(env, rf.start));
        ro.Set("end", location_to_js(env, rf.end));
        refs.Set(i, ro);
    }
    obj.Set("references", refs);

    Napi::Array chunks = Napi::Array::New(env, r.chunks.size());
    for (std::size_t i = 0; i < r.chunks.size(); ++i) {
        const auto& c = r.chunks[i];
        Napi::Object co = Napi::Object::New(env);
        co.Set("text", Napi::String::New(env, c.text));
        if (!c.symbol_id.empty()) {
            co.Set("symbolId", Napi::String::New(env, c.symbol_id));
            co.Set("symbolName", Napi::String::New(env, c.symbol_name));
            co.Set("symbolKind", Napi::String::New(env, c.symbol_kind));
        }
        co.Set("chunkIndex", Napi::Number::New(env, c.chunk_index));
        co.Set("start", location_to_js(env, c.start));
        co.Set("end", location_to_js(env, c.end));
        chunks.Set(i, co);
    }
    obj.Set("chunks", chunks);
    return obj;
}

Napi::Object index_result_to_js(Napi::Env env, const code_engine::IndexResult& idx) {
    Napi::Object out = Napi::Object::New(env);

    Napi::Array files = Napi::Array::New(env, idx.files.size());
    for (std::size_t i = 0; i < idx.files.size(); ++i) {
        files.Set(i, parse_result_to_js(env, idx.files[i]));
    }
    out.Set("files", files);
    out.Set("skipped", Napi::Number::New(env, static_cast<double>(idx.skipped)));

    Napi::Array nodes = Napi::Array::New(env, idx.nodes.size());
    for (std::size_t i = 0; i < idx.nodes.size(); ++i) {
        const auto& n = idx.nodes[i];
        Napi::Object no = Napi::Object::New(env);
        no.Set("id", Napi::String::New(env, n.id));
        no.Set("label", Napi::String::New(env, n.label));
        no.Set("kind", Napi::String::New(env, n.kind));
        no.Set("file", Napi::String::New(env, n.file));
        no.Set("language", Napi::String::New(env, n.language));
        no.Set("start", location_to_js(env, n.start));
        nodes.Set(i, no);
    }
    out.Set("nodes", nodes);

    Napi::Array edges = Napi::Array::New(env, idx.edges.size());
    for (std::size_t i = 0; i < idx.edges.size(); ++i) {
        const auto& e = idx.edges[i];
        Napi::Object eo = Napi::Object::New(env);
        eo.Set("from", Napi::String::New(env, e.from));
        eo.Set("to", Napi::String::New(env, e.to));
        eo.Set("kind", Napi::String::New(env, e.kind));
        eo.Set("status", Napi::String::New(env, e.status));
        eo.Set("reference", Napi::String::New(env, e.reference));
        eo.Set("line", Napi::Number::New(env, e.line));
        edges.Set(i, eo);
    }
    out.Set("edges", edges);
    return out;
}

code_engine::ScanOptions parse_scan_options(const Napi::CallbackInfo& info, std::size_t arg_idx) {
    code_engine::ScanOptions opts;
    if (info.Length() <= arg_idx || !info[arg_idx].IsObject()) {
        return opts;
    }
    Napi::Object o = info[arg_idx].As<Napi::Object>();
    if (o.Has("exclusions") && o.Get("exclusions").IsArray()) {
        Napi::Array arr = o.Get("exclusions").As<Napi::Array>();
        for (uint32_t i = 0; i < arr.Length(); ++i) {
            if (arr.Get(i).IsString()) {
                opts.exclusions.push_back(arr.Get(i).As<Napi::String>().Utf8Value());
            }
        }
    }
    if (o.Has("maxFileBytes") && o.Get("maxFileBytes").IsNumber()) {
        opts.max_file_bytes = static_cast<std::uint64_t>(o.Get("maxFileBytes").As<Napi::Number>().Int64Value());
    }
    if (o.Has("maxFiles") && o.Get("maxFiles").IsNumber()) {
        opts.max_files = static_cast<std::size_t>(o.Get("maxFiles").As<Napi::Number>().Int64Value());
    }
    if (o.Has("maxChunkChars") && o.Get("maxChunkChars").IsNumber()) {
        opts.max_chunk_chars = static_cast<std::size_t>(o.Get("maxChunkChars").As<Napi::Number>().Int64Value());
    }
    return opts;
}

Napi::Value GetEngineInfo(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    const auto ei = code_engine::get_engine_info();
    Napi::Object obj = Napi::Object::New(env);
    obj.Set("name", Napi::String::New(env, std::string(ei.name)));
    obj.Set("version", Napi::String::New(env, std::string(ei.version)));
    obj.Set("major", Napi::Number::New(env, ei.major));
    obj.Set("minor", Napi::Number::New(env, ei.minor));
    obj.Set("patch", Napi::Number::New(env, ei.patch));
    obj.Set("banner", Napi::String::New(env, std::string(code_engine::get_engine_banner())));
    return obj;
}

Napi::Value ParseSource(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 2 || !info[0].IsString() || !info[1].IsString()) {
        Napi::TypeError::New(env, "Expected (source: string, filePath: string)").ThrowAsJavaScriptException();
        return env.Null();
    }
    const std::string source = info[0].As<Napi::String>().Utf8Value();
    const std::string file_path = info[1].As<Napi::String>().Utf8Value();
    try {
        const auto lang = code_engine::detect_language(std::filesystem::path(file_path));
        const auto res = code_engine::parse_source(source, lang, file_path);
        return parse_result_to_js(env, res);
    } catch (const std::exception& ex) {
        Napi::Error::New(env, ex.what()).ThrowAsJavaScriptException();
        return env.Null();
    }
}

class IndexWorker final : public Napi::AsyncWorker {
  public:
    IndexWorker(Napi::Env env, std::string root_path, code_engine::ScanOptions options)
        : Napi::AsyncWorker(env),
          root_path_(std::move(root_path)),
          options_(std::move(options)),
          deferred_(Napi::Promise::Deferred::New(env)) {}

    Napi::Promise Promise() const { return deferred_.Promise(); }

  protected:
    void Execute() override {
        try {
            result_ = code_engine::index_repository(std::filesystem::path(root_path_), options_);
        } catch (const std::exception& ex) {
            SetError(ex.what());
        }
    }

    void OnOK() override {
        Napi::Env env = Env();
        deferred_.Resolve(index_result_to_js(env, result_));
    }

    void OnError(const Napi::Error& err) override { deferred_.Reject(err.Value()); }

  private:
    std::string root_path_;
    code_engine::ScanOptions options_;
    code_engine::IndexResult result_;
    Napi::Promise::Deferred deferred_;
};

Napi::Value IndexRepositoryAsync(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsString()) {
        Napi::TypeError::New(env, "Expected (rootPath: string, options?: object)")
            .ThrowAsJavaScriptException();
        return env.Null();
    }
    const std::string root_path = info[0].As<Napi::String>().Utf8Value();
    auto opts = parse_scan_options(info, 1);
    auto* worker = new IndexWorker(env, root_path, std::move(opts));
    Napi::Promise promise = worker->Promise();
    worker->Queue();
    return promise;
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
    exports.Set("getEngineInfo", Napi::Function::New(env, GetEngineInfo));
    exports.Set("parseSource", Napi::Function::New(env, ParseSource));
    exports.Set("indexRepository", Napi::Function::New(env, IndexRepositoryAsync));
    return exports;
}

} // namespace

NODE_API_MODULE(code_engine_napi, Init)
