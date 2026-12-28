var FeybonPdfCompose = (() => {
  var __create = Object.create;
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getProtoOf = Object.getPrototypeOf;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
    // If the importer is in node compatibility mode or this is not an ESM
    // file that has been converted to a CommonJS file using a Babel-
    // compatible transform (i.e. "__esModule" has not been set), then set
    // "default" to the CommonJS "module.exports" for node compatibility.
    isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
    mod
  ));
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // ../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/css-ref-reader.js
  var require_css_ref_reader = __commonJS({
    "../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/css-ref-reader.js"(exports, module) {
      var isCssSpace = (c) => c === " " || c === "	" || c === "\n" || c === "\r" || c === "\f";
      var cssTrim = (v) => {
        let a = 0;
        let b = v.length;
        while (a < b && isCssSpace(v[a])) a++;
        while (b > a && isCssSpace(v[b - 1])) b--;
        return a === 0 && b === v.length ? v : v.slice(a, b);
      };
      var CSS_CLOSER = { "(": ")", "[": "]", "{": "}" };
      var NEEDED = ["url", "str", "at", "open", "close", "body", "rparen", "unq"];
      function readCss(cssParser, CSS_KIND, { cssEscape, cssString }, imageSet, urlArg, decls, css) {
        const s = String(css ?? "");
        const n = s.length;
        const out = [];
        const stack = [];
        let faces = 0;
        let brackets = 0;
        let isets = 0;
        let parens = 0;
        let pendingFace = false;
        let decl = "";
        let pendingName = "";
        const isNameChar = (c) => /[A-Za-z0-9_-]/.test(c) || c.charCodeAt(0) > 127;
        const escapeAt = (k) => s[k] === "\\" && k + 1 < n && s[k + 1] !== "\n" && s[k + 1] !== "\r" && s[k + 1] !== "\f";
        const scanGap = (a, b) => {
          for (let k = a; k < b; ) {
            const c = s[k];
            if (c === "/" && s[k + 1] === "*") {
              const end = s.indexOf("*/", k + 2);
              k = end < 0 ? b : end + 2;
            } else if (isCssSpace(c)) k++;
            else if (parens > 0 || brackets > 0) k++;
            else if (c === ";") {
              decl = "";
              pendingName = "";
              k++;
            } else if (c === ":") {
              if (pendingName && !decl) decl = pendingName;
              pendingName = "";
              k++;
            } else if (isNameChar(c) || escapeAt(k)) {
              let name = "";
              while (k < b && (isNameChar(s[k]) || escapeAt(k))) {
                if (s[k] === "\\") {
                  const [d, next] = cssEscape(s, k);
                  name += d;
                  k = next;
                } else name += s[k++];
              }
              pendingName = decl ? "" : name.startsWith("--") ? name : name.toLowerCase();
            } else {
              pendingName = "";
              k++;
            }
          }
        };
        const open = (b) => {
          stack.push(b);
          if (b === "face") faces++;
          else if (b === "[") brackets++;
          else if (b === "iset") isets++;
          if (b !== "{" && b !== "[" && b !== "face") parens++;
        };
        const base = imageSet ? (from, to, kind, value) => ({ from, to, kind, value, fontFace: faces > 0, selector: brackets > 0, imageSet: isets > 0 && stack[stack.length - 1] !== "type" }) : (from, to, kind, value) => ({ from, to, kind, value, fontFace: faces > 0, selector: brackets > 0 });
        const push = decls ? (from, to, kind, value) => out.push({ ...base(from, to, kind, value), decl, inFunction: parens > 0 }) : (from, to, kind, value) => out.push(base(from, to, kind, value));
        const decode = (a, b) => {
          let v = "";
          for (let k = a; k < b; ) {
            if (s.charCodeAt(k) === 92) {
              const [d, next] = cssEscape(s, k);
              v += d;
              k = next;
            } else v += s[k++];
          }
          return v;
        };
        const nextSignificant = (at) => {
          let k = at;
          for (; ; ) {
            while (k < n && isCssSpace(s[k])) k++;
            if (s[k] !== "/" || s[k + 1] !== "*") return s[k];
            const end = s.indexOf("*/", k + 2);
            if (end < 0) return void 0;
            k = end + 2;
          }
        };
        const read = (rule, from) => {
          const r = cssParser.parse(s, rule, from);
          if (!r.ok) throw new Error(`CSS reference parser refused the input at ${r.error.at}: expected ${r.error.expected}`);
          return r.tree;
        };
        for (let pos = 0; ; ) {
          const { buf, top } = read("top", pos);
          let url = -1;
          let gap = pos;
          for (let k = 0; k < top; gap = buf[k + 2], k = buf[k + 3]) {
            const kind = buf[k];
            const from2 = buf[k + 1];
            const to = buf[k + 2];
            if (decls) scanGap(gap, from2);
            if (kind === CSS_KIND.str) push(from2, to, "string", cssString(s, from2)[0]);
            else if (kind === CSS_KIND.at) {
              pendingName = "";
              const owner = stack[stack.length - 1];
              if (decode(from2 + 1, to).toLowerCase() === "font-face" && (owner === void 0 || owner === "{" || owner === "face") && nextSignificant(to) === "{") pendingFace = true;
            } else if (kind === CSS_KIND.open) {
              const c = s.charCodeAt(from2);
              open(c === 123 && pendingFace ? "face" : c === 40 && imageSet ? imageSet(s, gap, from2, cssEscape) : s[from2]);
              if (c === 123) {
                pendingFace = false;
                decl = "";
              }
              pendingName = "";
            } else if (kind === CSS_KIND.close) {
              const owner = stack[stack.length - 1];
              if (owner && CSS_CLOSER[owner === "face" ? "{" : owner === "iset" || owner === "type" ? "(" : owner] === s[from2]) {
                stack.pop();
                if (owner === "face") faces--;
                else if (owner === "[") brackets--;
                else if (owner === "iset") isets--;
                if (owner !== "{" && owner !== "[" && owner !== "face") parens--;
              }
              if (s.charCodeAt(from2) === 125) {
                pendingFace = false;
                decl = "";
              }
              pendingName = "";
            } else if (kind === CSS_KIND.url) {
              url = k;
              pendingName = "";
            }
          }
          if (url < 0) break;
          const from = buf[url + 1];
          const afterName = buf[url + 2];
          const body = read("urlBody", afterName);
          const parts = [];
          for (let k = 0; k < body.top; k += 4) parts.push([body.buf[k], body.buf[k + 1], body.buf[k + 2]]);
          const [, , bodyEnd] = parts[0];
          const str = parts.find(([kind]) => kind === CSS_KIND.str);
          const closer = parts.find(([kind]) => kind === CSS_KIND.rparen);
          if (str) {
            const v = cssString(s, str[1])[0];
            if (closer) {
              push(from, closer[2], "url", v);
              pos = closer[2];
            } else {
              open("(");
              push(str[1], str[2], "string", v);
              if (urlArg) out[out.length - 1].urlArg = true;
              pos = str[2];
            }
          } else {
            const unq = parts.find(([kind]) => kind === CSS_KIND.unq);
            const end = closer ? closer[2] : unq ? unq[2] : bodyEnd;
            push(from, end, "url", cssTrim(decode(afterName, closer ? closer[1] : end)));
            pos = end;
          }
        }
        cssParser.parse("");
        return out;
      }
      function makeCssRefSpans(parser, { cssEscape, cssString }, { imageSet = null, urlArg = false, decls = false } = {}) {
        const kinds = Object.fromEntries(parser.parse("").tree.kinds.map((k, i) => [k, i]));
        for (const k of NEEDED) if (!Number.isInteger(kinds[k])) throw new Error(`the CSS grammar has no node kind "${k}", which the CSS reference reader needs`);
        const helpers = { cssEscape, cssString };
        return (css) => readCss(parser, kinds, helpers, imageSet, urlArg, decls, css);
      }
      var isCssWs = (c) => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
      var isHexDigit = (c) => c >= 48 && c <= 57 || c >= 65 && c <= 70 || c >= 97 && c <= 102;
      var isNonprintable = (c) => c <= 8 || c === 11 || c >= 14 && c <= 31 || c === 127;
      var isValidUrlToken = (text) => {
        const s = String(text);
        let i = s.indexOf("(");
        if (i < 0) return false;
        i++;
        const n = s.length;
        while (i < n && isCssWs(s.charCodeAt(i))) i++;
        const q = s.charCodeAt(i);
        if (q === 34 || q === 39) {
          i++;
          for (; ; ) {
            if (i >= n) return false;
            const c = s.charCodeAt(i);
            if (c === q) {
              i++;
              break;
            }
            if (c === 92) {
              if (i + 1 >= n) return false;
              i += 2;
              continue;
            }
            if (c === 10 || c === 13 || c === 12) return false;
            i++;
          }
        } else {
          while (i < n) {
            const c = s.charCodeAt(i);
            if (c === 92) {
              if (i + 1 >= n) return false;
              const d = s.charCodeAt(i + 1);
              if (isHexDigit(d)) {
                let j = i + 1;
                while (j < n && j < i + 7 && isHexDigit(s.charCodeAt(j))) j++;
                i = j;
                if (s.charCodeAt(i) === 13 && s.charCodeAt(i + 1) === 10) i += 2;
                else if (i < n && isCssWs(s.charCodeAt(i))) i++;
                continue;
              }
              if (d === 10 || d === 13 || d === 12) return false;
              i += 2;
              continue;
            }
            if (c === 34 || c === 39 || c === 40 || c === 41 || isCssWs(c) || isNonprintable(c)) break;
            i++;
          }
        }
        while (i < n && isCssWs(s.charCodeAt(i))) i++;
        if (s.charCodeAt(i) === 41) i++;
        return i === n;
      };
      module.exports = { makeCssRefSpans, isValidUrlToken, NEEDED };
    }
  });

  // ../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/css-token-readers.js
  var require_css_token_readers = __commonJS({
    "../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/css-token-readers.js"(exports, module) {
      var isCssNewline = (c) => c === "\n" || c === "\r" || c === "\f";
      var isCssSpace = (c) => c === " " || c === "	" || isCssNewline(c);
      var newlineLength = (s, i) => s[i] === "\r" && s[i + 1] === "\n" ? 2 : 1;
      function cssEscape(s, i) {
        const hex = /^[0-9a-fA-F]{1,6}/.exec(s.slice(i + 1, i + 7));
        if (hex) {
          let next = i + 1 + hex[0].length;
          if (isCssSpace(s[next] ?? "")) next += isCssNewline(s[next]) ? newlineLength(s, next) : 1;
          const cp = Number.parseInt(hex[0], 16);
          return [cp === 0 || cp >= 55296 && cp <= 57343 || cp > 1114111 ? "\uFFFD" : String.fromCodePoint(cp), next];
        }
        if (i + 1 >= s.length) return ["\uFFFD", i + 1];
        return [s[i + 1], i + 2];
      }
      function cssString(s, at) {
        const q = s[at];
        let v = "";
        let j = at + 1;
        while (j < s.length && s[j] !== q && !isCssNewline(s[j])) {
          if (s[j] !== "\\") {
            const from = j;
            while (j < s.length && s[j] !== q && s[j] !== "\\" && !isCssNewline(s[j])) j++;
            v += s.slice(from, j);
          } else if (j + 1 >= s.length) j++;
          else if (isCssNewline(s[j + 1])) j += 1 + newlineLength(s, j + 1);
          else {
            const [d, n] = cssEscape(s, j);
            v += d;
            j = n;
          }
        }
        return [v, s[j] === q ? j + 1 : j];
      }
      module.exports = { cssEscape, cssString, isCssNewline, isCssSpace, newlineLength };
    }
  });

  // ../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/css-ref.generated.js
  var require_css_ref_generated = __commonJS({
    "../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/css-ref.generated.js"(exports, module) {
      var T0 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var T1 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var T2 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var T3 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
      var T4 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
      var T5 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T6 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T7 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var T8 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T9 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T10 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T11 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T12 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var T13 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var T14 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var T15 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
      var T16 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
      var T17 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      var T18 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
      var T19 = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0]);
      var T20 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
      var T21 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T22 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T23 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T24 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T25 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
      var T26 = new Uint8Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
      var R0 = /[\u0000-\u002f\u003a-\uffff]/g;
      var R1 = /[\u0022-\u0023\u0027-\u0029\u002d\u002f-\u0039\u003c\u0040-\u005d\u005f\u0061-\u007b\u007d\u0080-\uffff]/g;
      var R2 = /[\u0000-\u0008\u000b\u000e-\u001f\u0021-\uffff]/g;
      var R3 = /[\u0009-\u000a\u000c-\u000d\u0020\u0022-\u0023\u0027-\u0029\u002c-\u002d\u002f-\u003c\u0040-\u005d\u005f\u0061-\u007b\u007d\u0080-\uffff]/g;
      var KINDS = ["str", "url", "at", "open", "close", "body", "rparen", "unq", "cmt", "ws", "hash", "ident", "semi", "colon", "comma"];
      var s = "";
      var n = 0;
      var i = 0;
      var depth = 0;
      var err = null;
      var buf = new Int32Array(256);
      var top = 0;
      var uf_0 = 2147483647;
      var uv_0 = -1;
      function ux_0(from) {
        if (uf_0 <= from && (uv_0 < 0 || uv_0 >= from)) return uv_0;
        uf_0 = from;
        return uv_0 = s.indexOf("*/", from);
      }
      var halted = false;
      function grow() {
        const next = new Int32Array(buf.length * 2);
        next.set(buf);
        buf = next;
      }
      function fail(expected) {
        if (!err) err = { at: i, expected, found: i < n ? s[i] : null };
        return false;
      }
      function r_wsUnit() {
        {
          const c0 = i < n ? s.charCodeAt(i) : -1;
          if (c0 === 13) {
            i++;
            {
              const c1 = i < n ? s.charCodeAt(i) : -1;
              if (c1 === 10) {
                i++;
              }
            }
          } else if (c0 >= 0 && c0 < 128 && T0[c0] === 1) {
            i++;
          } else return fail('"\\r" or a space');
        }
        return true;
      }
      function r_hexEscape() {
        {
          const c2 = i < n ? s.charCodeAt(i) : -1;
          if (!(c2 >= 0 && c2 < 128 && T1[c2] === 1)) return fail("a hex digit");
          i++;
        }
        {
          const c3 = i < n ? s.charCodeAt(i) : -1;
          if (c3 >= 0 && c3 < 128 && T1[c3] === 1) {
            i++;
            {
              const c4 = i < n ? s.charCodeAt(i) : -1;
              if (c4 >= 0 && c4 < 128 && T1[c4] === 1) {
                i++;
                {
                  const c5 = i < n ? s.charCodeAt(i) : -1;
                  if (c5 >= 0 && c5 < 128 && T1[c5] === 1) {
                    i++;
                    {
                      const c6 = i < n ? s.charCodeAt(i) : -1;
                      if (c6 >= 0 && c6 < 128 && T1[c6] === 1) {
                        i++;
                        {
                          const c7 = i < n ? s.charCodeAt(i) : -1;
                          if (c7 >= 0 && c7 < 128 && T1[c7] === 1) {
                            i++;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
        {
          const c8 = i < n ? s.charCodeAt(i) : -1;
          if (c8 >= 0 && c8 < 128 && T2[c8] === 1) {
            if (!r_wsUnit()) return false;
          }
        }
        return true;
      }
      function r_wideName() {
        for (let c9 = i < n ? s.charCodeAt(i) : -1; c9 >= 0 && c9 < 128 && T4[c9] === 1 || c9 >= 128 && c9 <= 65535; c9 = i < n ? s.charCodeAt(i) : -1) {
          {
            const c10 = c9;
            if (c10 === 92) {
              if (!r_escape()) return false;
            } else if (c10 >= 0 && c10 < 128 && T3[c10] === 1 || c10 >= 128 && c10 <= 65535) {
              i++;
            } else return fail('"\\\\" or a name character');
          }
        }
        return true;
      }
      function r_escape() {
        if ((i < n ? s.charCodeAt(i) : -1) !== 92) return fail('"\\\\"');
        i++;
        {
          const c11 = i < n ? s.charCodeAt(i) : -1;
          if (c11 >= 0 && c11 < 128 && T5[c11] === 1 || c11 >= 128 && c11 <= 65535) {
            {
              const c12 = c11;
              if (c12 >= 0 && c12 < 128 && T1[c12] === 1) {
                if (!r_hexEscape()) return false;
              } else if (c12 >= 0 && c12 < 128 && T6[c12] === 1 || c12 >= 128 && c12 <= 65535) {
                i++;
              } else return fail("a hex digit or an escaped character");
            }
          }
        }
        return true;
      }
      function r_stringDq() {
        {
          const c13 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c13] = 0;
          buf[c13 + 1] = i;
          if ((i < n ? s.charCodeAt(i) : -1) !== 34) return fail('"\\""');
          i++;
          for (let c14 = i < n ? s.charCodeAt(i) : -1; c14 >= 0 && c14 < 128 && T9[c14] === 1 || c14 >= 128 && c14 <= 65535; c14 = i < n ? s.charCodeAt(i) : -1) {
            {
              const c15 = c14;
              if (c15 === 92) {
                i++;
                {
                  const c16 = i < n ? s.charCodeAt(i) : -1;
                  if (c16 >= 0) {
                    {
                      const c17 = c16;
                      if (c17 >= 0 && c17 < 128 && T7[c17] === 1) {
                        {
                          const c18 = c17;
                          if (c18 === 13) {
                            i++;
                            {
                              const c19 = i < n ? s.charCodeAt(i) : -1;
                              if (c19 === 10) {
                                i++;
                              }
                            }
                          } else if (c18 === 10 || c18 === 12) {
                            i++;
                          } else return fail('"\\r" or a newline');
                        }
                      } else if (c17 >= 0 && c17 < 128 && T1[c17] === 1) {
                        if (!r_hexEscape()) return false;
                      } else if (c17 >= 0 && c17 < 128 && T6[c17] === 1 || c17 >= 128 && c17 <= 65535) {
                        i++;
                      } else return fail('"\\r", a newline, a hex digit or an escaped character');
                    }
                  }
                }
              } else if (c15 >= 0 && c15 < 128 && T8[c15] === 1 || c15 >= 128 && c15 <= 65535) {
                i++;
              } else return fail('"\\\\" or a string character');
            }
          }
          {
            const c20 = i < n ? s.charCodeAt(i) : -1;
            if (c20 === 34) {
              i++;
            }
          }
          buf[c13 + 2] = i;
          buf[c13 + 3] = top;
        }
        return true;
      }
      function r_stringSq() {
        {
          const c21 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c21] = 0;
          buf[c21 + 1] = i;
          if ((i < n ? s.charCodeAt(i) : -1) !== 39) return fail(`"'"`);
          i++;
          for (let c22 = i < n ? s.charCodeAt(i) : -1; c22 >= 0 && c22 < 128 && T11[c22] === 1 || c22 >= 128 && c22 <= 65535; c22 = i < n ? s.charCodeAt(i) : -1) {
            {
              const c23 = c22;
              if (c23 === 92) {
                i++;
                {
                  const c24 = i < n ? s.charCodeAt(i) : -1;
                  if (c24 >= 0) {
                    {
                      const c25 = c24;
                      if (c25 >= 0 && c25 < 128 && T7[c25] === 1) {
                        {
                          const c26 = c25;
                          if (c26 === 13) {
                            i++;
                            {
                              const c27 = i < n ? s.charCodeAt(i) : -1;
                              if (c27 === 10) {
                                i++;
                              }
                            }
                          } else if (c26 === 10 || c26 === 12) {
                            i++;
                          } else return fail('"\\r" or a newline');
                        }
                      } else if (c25 >= 0 && c25 < 128 && T1[c25] === 1) {
                        if (!r_hexEscape()) return false;
                      } else if (c25 >= 0 && c25 < 128 && T6[c25] === 1 || c25 >= 128 && c25 <= 65535) {
                        i++;
                      } else return fail('"\\r", a newline, a hex digit or an escaped character');
                    }
                  }
                }
              } else if (c23 >= 0 && c23 < 128 && T10[c23] === 1 || c23 >= 128 && c23 <= 65535) {
                i++;
              } else return fail('"\\\\" or a string character');
            }
          }
          {
            const c28 = i < n ? s.charCodeAt(i) : -1;
            if (c28 === 39) {
              i++;
            }
          }
          buf[c21 + 2] = i;
          buf[c21 + 3] = top;
        }
        return true;
      }
      function r_top() {
        for (let c29 = i < n ? s.charCodeAt(i) : -1; c29 >= 0; c29 = i < n ? s.charCodeAt(i) : -1) {
          if (!r_token()) return false;
        }
        return true;
      }
      function r_token() {
        {
          const c30 = i < n ? s.charCodeAt(i) : -1;
          if (c30 >= 0 && c30 < 128 && T12[c30] === 1 && t_0()) {
          } else if (c30 === 47) {
            i++;
            {
              const c60 = i < n ? s.charCodeAt(i) : -1;
              if (c60 === 42) {
                i++;
                {
                  const c61 = ux_0(i);
                  if (c61 >= 0 && c61 + 2 <= n) i = c61 + 2;
                  else {
                    i = n;
                  }
                }
              }
            }
          } else if (c30 === 34) {
            if (!r_stringDq()) return false;
          } else if (c30 === 39) {
            if (!r_stringSq()) return false;
          } else if (c30 === 64) {
            {
              const c62 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c62] = 2;
              buf[c62 + 1] = i;
              i++;
              if (!r_wideName()) return false;
              buf[c62 + 2] = i;
              buf[c62 + 3] = top;
            }
          } else if (c30 >= 0 && c30 < 128 && T15[c30] === 1 || c30 >= 128 && c30 <= 65535) {
            {
              const c64 = c30;
              if (c64 === 92) {
                if (!r_escape()) return false;
              } else if (c64 >= 0 && c64 < 128 && T16[c64] === 1 || c64 >= 128 && c64 <= 65535) {
                i++;
              } else return fail('"\\\\" or a name start');
            }
            if (!r_wideName()) return false;
            {
              const c65 = i < n ? s.charCodeAt(i) : -1;
              if (c65 === 40) {
                {
                  const c66 = top;
                  if (top + 4 > buf.length) grow();
                  top += 4;
                  buf[c66] = 3;
                  buf[c66 + 1] = i;
                  i++;
                  buf[c66 + 2] = i;
                  buf[c66 + 3] = top;
                }
              }
            }
          } else if (c30 === 35) {
            i++;
            if (!r_wideName()) return false;
          } else if (c30 >= 0 && c30 < 128 && T17[c30] === 1) {
            if (!e_0()) return false;
          } else if (c30 === 60) {
            {
              const c78 = c30;
              if (c78 === 60 && t_1()) {
              } else if (c78 === 60) {
                i++;
              } else return fail('"<!--" or "<"');
            }
          } else if (c30 >= 0 && c30 < 128 && T18[c30] === 1) {
            {
              const c79 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c79] = 3;
              buf[c79 + 1] = i;
              i++;
              buf[c79 + 2] = i;
              buf[c79 + 3] = top;
            }
          } else if (c30 >= 0 && c30 < 128 && T19[c30] === 1) {
            {
              const c80 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c80] = 4;
              buf[c80 + 1] = i;
              i++;
              buf[c80 + 2] = i;
              buf[c80 + 3] = top;
            }
          } else if (c30 >= 0 && c30 < 128 && T20[c30] === 1) {
            {
              const c82 = i;
              let c83 = i;
              const c84 = n;
              const c85 = s;
              const c86 = c83 + 16 < c84 ? c83 + 16 : c84;
              while (c83 < c86) {
                const c81 = c85.charCodeAt(c83);
                if (!(c81 >= 0 && c81 < 128 && T20[c81] === 1)) break;
                c83++;
              }
              if (c83 === c86 && c83 < c84) {
                if (c84 !== c85.length) {
                  while (c83 < c84) {
                    const c81 = c85.charCodeAt(c83);
                    if (!(c81 >= 0 && c81 < 128 && T20[c81] === 1)) break;
                    c83++;
                  }
                } else {
                  R1.lastIndex = c83;
                  c83 = R1.test(c85) ? R1.lastIndex - 1 : c84;
                }
              }
              i = c83;
              if (i === c82) return fail("a character");
            }
          } else return fail(`"U", "u", "\\\\", "/", "\\"", "'", "@", a name start, "#", a digit, "<!--", "<", an opener, a closer or a character`);
        }
        return true;
      }
      function r_urlBody() {
        {
          const c87 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c87] = 5;
          buf[c87 + 1] = i;
          {
            let c90 = i;
            const c91 = n;
            const c92 = s;
            const c93 = c90 + 16 < c91 ? c90 + 16 : c91;
            while (c90 < c93) {
              const c88 = c92.charCodeAt(c90);
              if (!(c88 >= 0 && c88 < 128 && T2[c88] === 1)) break;
              c90++;
            }
            if (c90 === c93 && c90 < c91) {
              if (c91 !== c92.length) {
                while (c90 < c91) {
                  const c88 = c92.charCodeAt(c90);
                  if (!(c88 >= 0 && c88 < 128 && T2[c88] === 1)) break;
                  c90++;
                }
              } else {
                R2.lastIndex = c90;
                c90 = R2.test(c92) ? R2.lastIndex - 1 : c91;
              }
            }
            i = c90;
          }
          {
            const c94 = i < n ? s.charCodeAt(i) : -1;
            if (c94 === 34 || c94 === 39) {
              {
                const c95 = c94;
                if (c95 === 34) {
                  if (!r_stringDq()) return false;
                } else if (c95 === 39) {
                  if (!r_stringSq()) return false;
                } else return fail(`"\\"" or "'"`);
              }
              {
                let c98 = i;
                const c99 = n;
                const c100 = s;
                const c101 = c98 + 16 < c99 ? c98 + 16 : c99;
                while (c98 < c101) {
                  const c96 = c100.charCodeAt(c98);
                  if (!(c96 >= 0 && c96 < 128 && T2[c96] === 1)) break;
                  c98++;
                }
                if (c98 === c101 && c98 < c99) {
                  if (c99 !== c100.length) {
                    while (c98 < c99) {
                      const c96 = c100.charCodeAt(c98);
                      if (!(c96 >= 0 && c96 < 128 && T2[c96] === 1)) break;
                      c98++;
                    }
                  } else {
                    R2.lastIndex = c98;
                    c98 = R2.test(c100) ? R2.lastIndex - 1 : c99;
                  }
                }
                i = c98;
              }
              {
                const c102 = i < n ? s.charCodeAt(i) : -1;
                if (c102 === 41) {
                  {
                    const c103 = top;
                    if (top + 4 > buf.length) grow();
                    top += 4;
                    buf[c103] = 6;
                    buf[c103 + 1] = i;
                    i++;
                    buf[c103 + 2] = i;
                    buf[c103 + 3] = top;
                  }
                }
              }
            } else if (c94 >= 0 && c94 < 128 && T21[c94] === 1 || c94 >= 128 && c94 <= 65535) {
              {
                const c104 = top;
                if (top + 4 > buf.length) grow();
                top += 4;
                buf[c104] = 7;
                buf[c104 + 1] = i;
                {
                  const c105 = c94;
                  if (c105 >= 0 && c105 < 128 && T22[c105] === 1 || c105 >= 128 && c105 <= 65535) {
                    {
                      const c106 = c105;
                      if (c106 === 92) {
                        if (!r_escape()) return false;
                      } else if (c106 >= 0 && c106 < 128 && T23[c106] === 1 || c106 >= 128 && c106 <= 65535) {
                        i++;
                      } else return fail('"\\\\" or a character');
                    }
                    for (let c107 = i < n ? s.charCodeAt(i) : -1; c107 >= 0 && c107 < 128 && T25[c107] === 1 || c107 >= 128 && c107 <= 65535; c107 = i < n ? s.charCodeAt(i) : -1) {
                      {
                        const c108 = c107;
                        if (c108 === 92) {
                          if (!r_escape()) return false;
                        } else if (c108 >= 0 && c108 < 128 && T24[c108] === 1 || c108 >= 128 && c108 <= 65535) {
                          i++;
                        } else return fail('"\\\\" or a character');
                      }
                    }
                    {
                      const c109 = i < n ? s.charCodeAt(i) : -1;
                      if (c109 === 41) {
                        {
                          const c110 = top;
                          if (top + 4 > buf.length) grow();
                          top += 4;
                          buf[c110] = 6;
                          buf[c110 + 1] = i;
                          i++;
                          buf[c110 + 2] = i;
                          buf[c110 + 3] = top;
                        }
                      }
                    }
                  } else if (c105 === 41) {
                    {
                      const c111 = top;
                      if (top + 4 > buf.length) grow();
                      top += 4;
                      buf[c111] = 6;
                      buf[c111 + 1] = i;
                      i++;
                      buf[c111 + 2] = i;
                      buf[c111 + 3] = top;
                    }
                  } else return fail('"\\\\", a character or ")"');
                }
                buf[c104 + 2] = i;
                buf[c104 + 3] = top;
              }
            } else {
            }
          }
          buf[c87 + 2] = i;
          buf[c87 + 3] = top;
          halted = true;
          n = i;
        }
        return true;
      }
      function r_sheet() {
        for (let c112 = i < n ? s.charCodeAt(i) : -1; c112 >= 0; c112 = i < n ? s.charCodeAt(i) : -1) {
          if (!r_sheetToken()) return false;
        }
        return true;
      }
      function r_sheetToken() {
        {
          const c113 = i < n ? s.charCodeAt(i) : -1;
          if (c113 >= 0 && c113 < 128 && T12[c113] === 1 && t_2()) {
          } else if (c113 === 47) {
            {
              const c143 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c143] = 8;
              buf[c143 + 1] = i;
              i++;
              {
                const c144 = i < n ? s.charCodeAt(i) : -1;
                if (c144 === 42) {
                  i++;
                  {
                    const c145 = ux_0(i);
                    if (c145 >= 0 && c145 + 2 <= n) i = c145 + 2;
                    else {
                      i = n;
                    }
                  }
                }
              }
              buf[c143 + 2] = i;
              buf[c143 + 3] = top;
            }
          } else if (c113 === 34) {
            if (!r_stringDq()) return false;
          } else if (c113 === 39) {
            if (!r_stringSq()) return false;
          } else if (c113 >= 0 && c113 < 128 && T2[c113] === 1) {
            {
              const c146 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c146] = 9;
              buf[c146 + 1] = i;
              {
                const c148 = i;
                let c149 = i;
                const c150 = n;
                const c151 = s;
                const c152 = c149 + 16 < c150 ? c149 + 16 : c150;
                while (c149 < c152) {
                  const c147 = c151.charCodeAt(c149);
                  if (!(c147 >= 0 && c147 < 128 && T2[c147] === 1)) break;
                  c149++;
                }
                if (c149 === c152 && c149 < c150) {
                  if (c150 !== c151.length) {
                    while (c149 < c150) {
                      const c147 = c151.charCodeAt(c149);
                      if (!(c147 >= 0 && c147 < 128 && T2[c147] === 1)) break;
                      c149++;
                    }
                  } else {
                    R2.lastIndex = c149;
                    c149 = R2.test(c151) ? R2.lastIndex - 1 : c150;
                  }
                }
                i = c149;
                if (i === c148) return fail("a space");
              }
              buf[c146 + 2] = i;
              buf[c146 + 3] = top;
            }
          } else if (c113 === 64) {
            {
              const c153 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c153] = 2;
              buf[c153 + 1] = i;
              i++;
              {
                const c154 = i < n ? s.charCodeAt(i) : -1;
                if (c154 >= 0 && c154 < 128 && T15[c154] === 1 || c154 >= 128 && c154 <= 65535) {
                  {
                    const c155 = c154;
                    if (c155 === 92) {
                      if (!r_escape()) return false;
                    } else if (c155 >= 0 && c155 < 128 && T16[c155] === 1 || c155 >= 128 && c155 <= 65535) {
                      i++;
                    } else return fail('"\\\\" or a name start');
                  }
                  if (!r_wideName()) return false;
                }
              }
              buf[c153 + 2] = i;
              buf[c153 + 3] = top;
            }
          } else if (c113 === 35) {
            {
              const c156 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c156] = 10;
              buf[c156 + 1] = i;
              i++;
              if (!r_wideName()) return false;
              buf[c156 + 2] = i;
              buf[c156 + 3] = top;
            }
          } else if (c113 >= 0 && c113 < 128 && T15[c113] === 1 || c113 >= 128 && c113 <= 65535) {
            {
              const c157 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c157] = 11;
              buf[c157 + 1] = i;
              {
                const c158 = c113;
                if (c158 === 92) {
                  if (!r_escape()) return false;
                } else if (c158 >= 0 && c158 < 128 && T16[c158] === 1 || c158 >= 128 && c158 <= 65535) {
                  i++;
                } else return fail('"\\\\" or a name start');
              }
              if (!r_wideName()) return false;
              buf[c157 + 2] = i;
              buf[c157 + 3] = top;
            }
            {
              const c159 = i < n ? s.charCodeAt(i) : -1;
              if (c159 === 40) {
                {
                  const c160 = top;
                  if (top + 4 > buf.length) grow();
                  top += 4;
                  buf[c160] = 3;
                  buf[c160 + 1] = i;
                  i++;
                  buf[c160 + 2] = i;
                  buf[c160 + 3] = top;
                }
              }
            }
          } else if (c113 >= 0 && c113 < 128 && T18[c113] === 1) {
            {
              const c161 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c161] = 3;
              buf[c161 + 1] = i;
              i++;
              buf[c161 + 2] = i;
              buf[c161 + 3] = top;
            }
          } else if (c113 >= 0 && c113 < 128 && T19[c113] === 1) {
            {
              const c162 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c162] = 4;
              buf[c162 + 1] = i;
              i++;
              buf[c162 + 2] = i;
              buf[c162 + 3] = top;
            }
          } else if (c113 === 59) {
            {
              const c163 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c163] = 12;
              buf[c163 + 1] = i;
              i++;
              buf[c163 + 2] = i;
              buf[c163 + 3] = top;
            }
          } else if (c113 === 58) {
            {
              const c164 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c164] = 13;
              buf[c164 + 1] = i;
              i++;
              buf[c164 + 2] = i;
              buf[c164 + 3] = top;
            }
          } else if (c113 === 44) {
            {
              const c165 = top;
              if (top + 4 > buf.length) grow();
              top += 4;
              buf[c165] = 14;
              buf[c165 + 1] = i;
              i++;
              buf[c165 + 2] = i;
              buf[c165 + 3] = top;
            }
          } else if (c113 >= 0 && c113 < 128 && T17[c113] === 1) {
            if (!e_0()) return false;
          } else if (c113 === 60) {
            {
              const c166 = c113;
              if (c166 === 60 && t_1()) {
              } else if (c166 === 60) {
                i++;
              } else return fail('"<!--" or "<"');
            }
          } else if (c113 >= 0 && c113 < 128 && T26[c113] === 1) {
            {
              const c168 = i;
              let c169 = i;
              const c170 = n;
              const c171 = s;
              const c172 = c169 + 16 < c170 ? c169 + 16 : c170;
              while (c169 < c172) {
                const c167 = c171.charCodeAt(c169);
                if (!(c167 >= 0 && c167 < 128 && T26[c167] === 1)) break;
                c169++;
              }
              if (c169 === c172 && c169 < c170) {
                if (c170 !== c171.length) {
                  while (c169 < c170) {
                    const c167 = c171.charCodeAt(c169);
                    if (!(c167 >= 0 && c167 < 128 && T26[c167] === 1)) break;
                    c169++;
                  }
                } else {
                  R3.lastIndex = c169;
                  c169 = R3.test(c171) ? R3.lastIndex - 1 : c170;
                }
              }
              i = c169;
              if (i === c168) return fail("a character");
            }
          } else return fail(`"U", "u", "\\\\", "/", "\\"", "'", a space, "@", "#", a name start, an opener, a closer, ";", ":", ",", a digit, "<!--", "<" or a character`);
        }
        return true;
      }
      function e_0() {
        {
          const c67 = i < n ? s.charCodeAt(i) : -1;
          if (!(c67 >= 0 && c67 < 128 && T17[c67] === 1)) return fail("a digit");
          i++;
        }
        {
          let c70 = i;
          const c71 = n;
          const c72 = s;
          const c73 = c70 + 16 < c71 ? c70 + 16 : c71;
          while (c70 < c73) {
            const c68 = c72.charCodeAt(c70);
            if (!(c68 >= 0 && c68 < 128 && T17[c68] === 1)) break;
            c70++;
          }
          if (c70 === c73 && c70 < c71) {
            if (c71 !== c72.length) {
              while (c70 < c71) {
                const c68 = c72.charCodeAt(c70);
                if (!(c68 >= 0 && c68 < 128 && T17[c68] === 1)) break;
                c70++;
              }
            } else {
              R0.lastIndex = c70;
              c70 = R0.test(c72) ? R0.lastIndex - 1 : c71;
            }
          }
          i = c70;
        }
        {
          const c74 = i < n ? s.charCodeAt(i) : -1;
          if (c74 >= 0 && c74 < 128 && T15[c74] === 1 || c74 >= 128 && c74 <= 65535) {
            {
              const c75 = c74;
              if (c75 === 92) {
                if (!r_escape()) return false;
              } else if (c75 >= 0 && c75 < 128 && T16[c75] === 1 || c75 >= 128 && c75 <= 65535) {
                i++;
              } else return fail('"\\\\" or a name start');
            }
            if (!r_wideName()) return false;
          }
        }
        return true;
      }
      function t_0() {
        const i0 = i;
        const n0 = n;
        const top0 = top;
        const d0 = depth;
        const e0 = err;
        n = Math.min(n0, i0 + 32);
        const ok = b_0();
        n = n0;
        if (ok && err === e0) {
          const c31 = i < n ? s.charCodeAt(i) : -1;
          if (c31 < 0 || c31 >= 0) {
            if (halted) n = i;
            return true;
          }
        }
        halted = false;
        i = i0;
        top = top0;
        depth = d0;
        err = e0;
        return false;
      }
      function b_0() {
        {
          const c32 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c32] = 1;
          buf[c32 + 1] = i;
          {
            const c33 = i < n ? s.charCodeAt(i) : -1;
            if (c33 === 85 || c33 === 117) {
              i++;
            } else if (c33 === 92) {
              i++;
              {
                const c34 = i < n ? s.charCodeAt(i) : -1;
                if (c34 === 85 || c34 === 117) {
                  i++;
                } else if (c34 >= 0 && c34 < 128 && T13[c34] === 1) {
                  {
                    const c35 = c34;
                    if (c35 === 48) {
                      i++;
                      {
                        const c36 = i < n ? s.charCodeAt(i) : -1;
                        if (c36 === 48) {
                          i++;
                          {
                            const c37 = i < n ? s.charCodeAt(i) : -1;
                            if (c37 === 48) {
                              i++;
                              {
                                const c38 = i < n ? s.charCodeAt(i) : -1;
                                if (c38 === 48) {
                                  i++;
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                  {
                    const c39 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c39 === 53 || c39 === 55)) return fail('"5", "7"');
                    i++;
                  }
                  {
                    const c40 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c40 === 53)) return fail('"5"');
                    i++;
                  }
                  {
                    const c41 = i < n ? s.charCodeAt(i) : -1;
                    if (c41 >= 0 && c41 < 128 && T2[c41] === 1) {
                      if (!r_wsUnit()) return false;
                    }
                  }
                } else return fail('"U", "u", "0" or "5", "7"');
              }
            } else return fail('"U", "u" or "\\\\"');
          }
          {
            const c42 = i < n ? s.charCodeAt(i) : -1;
            if (c42 === 82 || c42 === 114) {
              i++;
            } else if (c42 === 92) {
              i++;
              {
                const c43 = i < n ? s.charCodeAt(i) : -1;
                if (c43 === 82 || c43 === 114) {
                  i++;
                } else if (c43 >= 0 && c43 < 128 && T13[c43] === 1) {
                  {
                    const c44 = c43;
                    if (c44 === 48) {
                      i++;
                      {
                        const c45 = i < n ? s.charCodeAt(i) : -1;
                        if (c45 === 48) {
                          i++;
                          {
                            const c46 = i < n ? s.charCodeAt(i) : -1;
                            if (c46 === 48) {
                              i++;
                              {
                                const c47 = i < n ? s.charCodeAt(i) : -1;
                                if (c47 === 48) {
                                  i++;
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                  {
                    const c48 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c48 === 53 || c48 === 55)) return fail('"5", "7"');
                    i++;
                  }
                  {
                    const c49 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c49 === 50)) return fail('"2"');
                    i++;
                  }
                  {
                    const c50 = i < n ? s.charCodeAt(i) : -1;
                    if (c50 >= 0 && c50 < 128 && T2[c50] === 1) {
                      if (!r_wsUnit()) return false;
                    }
                  }
                } else return fail('"R", "r", "0" or "5", "7"');
              }
            } else return fail('"R", "r" or "\\\\"');
          }
          {
            const c51 = i < n ? s.charCodeAt(i) : -1;
            if (c51 === 76 || c51 === 108) {
              i++;
            } else if (c51 === 92) {
              i++;
              {
                const c52 = i < n ? s.charCodeAt(i) : -1;
                if (c52 === 76 || c52 === 108) {
                  i++;
                } else if (c52 >= 0 && c52 < 128 && T14[c52] === 1) {
                  {
                    const c53 = c52;
                    if (c53 === 48) {
                      i++;
                      {
                        const c54 = i < n ? s.charCodeAt(i) : -1;
                        if (c54 === 48) {
                          i++;
                          {
                            const c55 = i < n ? s.charCodeAt(i) : -1;
                            if (c55 === 48) {
                              i++;
                              {
                                const c56 = i < n ? s.charCodeAt(i) : -1;
                                if (c56 === 48) {
                                  i++;
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                  {
                    const c57 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c57 === 52 || c57 === 54)) return fail('"4", "6"');
                    i++;
                  }
                  {
                    const c58 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c58 === 67 || c58 === 99)) return fail('"C", "c"');
                    i++;
                  }
                  {
                    const c59 = i < n ? s.charCodeAt(i) : -1;
                    if (c59 >= 0 && c59 < 128 && T2[c59] === 1) {
                      if (!r_wsUnit()) return false;
                    }
                  }
                } else return fail('"L", "l", "0" or "4", "6"');
              }
            } else return fail('"L", "l" or "\\\\"');
          }
          if ((i < n ? s.charCodeAt(i) : -1) !== 40) return fail('"("');
          i++;
          buf[c32 + 2] = i;
          buf[c32 + 3] = top;
          halted = true;
          n = i;
        }
        return true;
      }
      function t_1() {
        const i0 = i;
        const n0 = n;
        const top0 = top;
        const d0 = depth;
        const e0 = err;
        n = Math.min(n0, i0 + 4);
        const ok = b_1();
        n = n0;
        if (ok && err === e0) {
          const c77 = i < n ? s.charCodeAt(i) : -1;
          if (c77 < 0 || c77 >= 0) {
            if (halted) n = i;
            return true;
          }
        }
        halted = false;
        i = i0;
        top = top0;
        depth = d0;
        err = e0;
        return false;
      }
      function b_1() {
        if (i + 4 > n || !s.startsWith("<!--", i)) return fail('"<!--"');
        i += 4;
        return true;
      }
      function t_2() {
        const i0 = i;
        const n0 = n;
        const top0 = top;
        const d0 = depth;
        const e0 = err;
        n = Math.min(n0, i0 + 32);
        const ok = b_2();
        n = n0;
        if (ok && err === e0) {
          const c114 = i < n ? s.charCodeAt(i) : -1;
          if (c114 < 0 || c114 >= 0) {
            if (halted) n = i;
            return true;
          }
        }
        halted = false;
        i = i0;
        top = top0;
        depth = d0;
        err = e0;
        return false;
      }
      function b_2() {
        {
          const c115 = top;
          if (top + 4 > buf.length) grow();
          top += 4;
          buf[c115] = 1;
          buf[c115 + 1] = i;
          {
            const c116 = i < n ? s.charCodeAt(i) : -1;
            if (c116 === 85 || c116 === 117) {
              i++;
            } else if (c116 === 92) {
              i++;
              {
                const c117 = i < n ? s.charCodeAt(i) : -1;
                if (c117 === 85 || c117 === 117) {
                  i++;
                } else if (c117 >= 0 && c117 < 128 && T13[c117] === 1) {
                  {
                    const c118 = c117;
                    if (c118 === 48) {
                      i++;
                      {
                        const c119 = i < n ? s.charCodeAt(i) : -1;
                        if (c119 === 48) {
                          i++;
                          {
                            const c120 = i < n ? s.charCodeAt(i) : -1;
                            if (c120 === 48) {
                              i++;
                              {
                                const c121 = i < n ? s.charCodeAt(i) : -1;
                                if (c121 === 48) {
                                  i++;
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                  {
                    const c122 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c122 === 53 || c122 === 55)) return fail('"5", "7"');
                    i++;
                  }
                  {
                    const c123 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c123 === 53)) return fail('"5"');
                    i++;
                  }
                  {
                    const c124 = i < n ? s.charCodeAt(i) : -1;
                    if (c124 >= 0 && c124 < 128 && T2[c124] === 1) {
                      if (!r_wsUnit()) return false;
                    }
                  }
                } else return fail('"U", "u", "0" or "5", "7"');
              }
            } else return fail('"U", "u" or "\\\\"');
          }
          {
            const c125 = i < n ? s.charCodeAt(i) : -1;
            if (c125 === 82 || c125 === 114) {
              i++;
            } else if (c125 === 92) {
              i++;
              {
                const c126 = i < n ? s.charCodeAt(i) : -1;
                if (c126 === 82 || c126 === 114) {
                  i++;
                } else if (c126 >= 0 && c126 < 128 && T13[c126] === 1) {
                  {
                    const c127 = c126;
                    if (c127 === 48) {
                      i++;
                      {
                        const c128 = i < n ? s.charCodeAt(i) : -1;
                        if (c128 === 48) {
                          i++;
                          {
                            const c129 = i < n ? s.charCodeAt(i) : -1;
                            if (c129 === 48) {
                              i++;
                              {
                                const c130 = i < n ? s.charCodeAt(i) : -1;
                                if (c130 === 48) {
                                  i++;
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                  {
                    const c131 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c131 === 53 || c131 === 55)) return fail('"5", "7"');
                    i++;
                  }
                  {
                    const c132 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c132 === 50)) return fail('"2"');
                    i++;
                  }
                  {
                    const c133 = i < n ? s.charCodeAt(i) : -1;
                    if (c133 >= 0 && c133 < 128 && T2[c133] === 1) {
                      if (!r_wsUnit()) return false;
                    }
                  }
                } else return fail('"R", "r", "0" or "5", "7"');
              }
            } else return fail('"R", "r" or "\\\\"');
          }
          {
            const c134 = i < n ? s.charCodeAt(i) : -1;
            if (c134 === 76 || c134 === 108) {
              i++;
            } else if (c134 === 92) {
              i++;
              {
                const c135 = i < n ? s.charCodeAt(i) : -1;
                if (c135 === 76 || c135 === 108) {
                  i++;
                } else if (c135 >= 0 && c135 < 128 && T14[c135] === 1) {
                  {
                    const c136 = c135;
                    if (c136 === 48) {
                      i++;
                      {
                        const c137 = i < n ? s.charCodeAt(i) : -1;
                        if (c137 === 48) {
                          i++;
                          {
                            const c138 = i < n ? s.charCodeAt(i) : -1;
                            if (c138 === 48) {
                              i++;
                              {
                                const c139 = i < n ? s.charCodeAt(i) : -1;
                                if (c139 === 48) {
                                  i++;
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                  {
                    const c140 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c140 === 52 || c140 === 54)) return fail('"4", "6"');
                    i++;
                  }
                  {
                    const c141 = i < n ? s.charCodeAt(i) : -1;
                    if (!(c141 === 67 || c141 === 99)) return fail('"C", "c"');
                    i++;
                  }
                  {
                    const c142 = i < n ? s.charCodeAt(i) : -1;
                    if (c142 >= 0 && c142 < 128 && T2[c142] === 1) {
                      if (!r_wsUnit()) return false;
                    }
                  }
                } else return fail('"L", "l", "0" or "4", "6"');
              }
            } else return fail('"L", "l" or "\\\\"');
          }
          if ((i < n ? s.charCodeAt(i) : -1) !== 40) return fail('"("');
          i++;
          buf[c115 + 2] = i;
          buf[c115 + 3] = top;
          halted = true;
          n = i;
        }
        return true;
      }
      var RULES = { "wsUnit": r_wsUnit, "hexEscape": r_hexEscape, "wideName": r_wideName, "escape": r_escape, "stringDq": r_stringDq, "stringSq": r_stringSq, "top": r_top, "token": r_token, "urlBody": r_urlBody, "sheet": r_sheet, "sheetToken": r_sheetToken };
      var OK = { ok: true, tree: { buf, top: 0, kinds: KINDS, end: 0 } };
      function parse(input, rule = "top", from = 0) {
        let start = r_top;
        if (rule !== "top") {
          const named = Object.hasOwn(RULES, rule) ? RULES[rule] : void 0;
          if (!named) throw new Error('segno: no rule "' + rule + '"');
          start = named;
        }
        if (input !== s) {
          uf_0 = 2147483647;
        }
        s = input;
        n = s.length;
        if (!(from >= 0 && from <= n && Number.isInteger(from))) throw new Error("segno: from must be a whole number from 0 to " + n + ", not " + from);
        i = from;
        halted = false;
        depth = 0;
        err = null;
        top = 0;
        if (buf.length > 65536) {
          buf = new Int32Array(256);
          OK.tree.buf = buf;
        }
        const ok = start();
        if (ok && i < n) fail("end of input");
        const e = err;
        if (!ok || e) return { ok: false, error: e ?? { at: i, expected: "a valid input", found: null } };
        OK.tree.buf = buf;
        OK.tree.top = top;
        OK.tree.end = n;
        return OK;
      }
      module.exports = { parse };
    }
  });

  // ../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/css-tokens.js
  var require_css_tokens = __commonJS({
    "../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/css-tokens.js"(exports, module) {
      var cssGrammar = require_css_ref_generated();
      var tokenWork = { parses: 0, tokens: 0 };
      var cssParser = cssGrammar;
      var KIND = Object.fromEntries(cssGrammar.parse("", "sheet").tree.kinds.map((k, i) => [k, i]));
      var PUNCT = { 123: "{", 125: "}", 40: "(", 41: ")", 91: "[", 93: "]" };
      var NAMED = [];
      NAMED[KIND.cmt] = "comment";
      NAMED[KIND.str] = "string";
      NAMED[KIND.ws] = "ws";
      NAMED[KIND.hash] = "hash";
      NAMED[KIND.at] = "at";
      NAMED[KIND.semi] = ";";
      NAMED[KIND.colon] = ":";
      NAMED[KIND.comma] = ",";
      function parse(s, rule, from) {
        tokenWork.parses++;
        const r = cssGrammar.parse(s, rule, from);
        if (!r.ok) throw new Error(`CSS tokenizer refused the input at ${r.error.at}: expected ${r.error.expected}`);
        return r.tree;
      }
      function eachCssToken(css, visit, from = 0, to) {
        const host = String(css ?? "");
        const end = to === void 0 ? host.length : Math.min(to, host.length);
        const start = Math.max(0, Math.min(from, end));
        const s = start === 0 && end === host.length ? host : host.slice(start, end);
        const n = s.length;
        const emit = (type, a, b) => {
          tokenWork.tokens++;
          visit(type, a + start, b + start);
        };
        let pos = 0;
        while (pos < n) {
          const tree = parse(s, "sheet", pos);
          const top = tree.top;
          const stoppedAt = tree.end;
          const buf = tree.buf.slice(0, top);
          let gap = pos;
          let urlAt = -1;
          for (let k = 0; k < top; k = buf[k + 3]) {
            const kind = buf[k];
            const a = buf[k + 1];
            const b = buf[k + 2];
            if (a > gap) emit("other", gap, a);
            gap = b;
            if (kind === KIND.url) {
              urlAt = a;
              break;
            }
            if (kind === KIND.open || kind === KIND.close) emit(PUNCT[s.charCodeAt(a)], a, b);
            else if (kind === KIND.ident) {
              const next = buf[k + 3];
              if (next < top && buf[next] === KIND.open && buf[next + 1] === b && s.charCodeAt(b) === 40) {
                emit("function", a, b + 1);
                gap = b + 1;
                k = next;
              } else emit("ident", a, b);
            } else if (kind === KIND.at || kind === KIND.hash) emit(b - a > 1 ? NAMED[kind] : "other", a, b);
            else if (kind === KIND.cmt) emit(b - a > 1 ? "comment" : "other", a, b);
            else emit(NAMED[kind], a, b);
          }
          if (urlAt < 0) {
            if (stoppedAt !== n) throw new Error(`CSS tokenizer stopped at ${stoppedAt} of ${n}`);
            if (gap < n) emit("other", gap, n);
            break;
          }
          const nameEnd = gap;
          const parsed = parse(s, "urlBody", nameEnd);
          const body = { top: parsed.top, buf: parsed.buf.slice(0, parsed.top) };
          const bodyEnd = body.top ? body.buf[2] : nameEnd;
          let quoted = false;
          for (let k = 0; k < body.top; k += 4) if (body.buf[k] === KIND.str) quoted = true;
          if (!quoted) {
            emit("url", urlAt, bodyEnd);
            pos = bodyEnd;
            continue;
          }
          emit("function", urlAt, nameEnd);
          let at = nameEnd;
          for (let k = 0; k < body.top; k += 4) {
            const kind = body.buf[k];
            const a = body.buf[k + 1];
            const b = body.buf[k + 2];
            if (kind !== KIND.str && kind !== KIND.rparen) continue;
            if (a > at) emit("ws", at, a);
            emit(kind === KIND.str ? "string" : ")", a, b);
            at = b;
          }
          if (bodyEnd > at) emit("ws", at, bodyEnd);
          pos = bodyEnd;
        }
      }
      function cssTokens(css, from = 0, to) {
        const out = [];
        eachCssToken(css, (type, a, b) => out.push({ type, from: a, to: b }), from, to);
        return out;
      }
      var isTrivia = (type) => type === "ws" || type === "comment";
      var ESCAPE = /\\(?:(\r\n|[\n\r\f])|([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|([\s\S]))|\\$/g;
      function cssUnescape(text) {
        if (!text.includes("\\")) return text;
        return text.replace(ESCAPE, (_m, newline, hex, ch) => {
          if (newline !== void 0) return "";
          if (hex !== void 0) {
            const cp = Number.parseInt(hex, 16);
            return cp === 0 || cp >= 55296 && cp <= 57343 || cp > 1114111 ? "\uFFFD" : String.fromCodePoint(cp);
          }
          return ch === void 0 ? "\uFFFD" : ch;
        });
      }
      function cssStringValue(css, from, to) {
        const q = css[from];
        let closed = false;
        if (to - from >= 2 && css[to - 1] === q) {
          let k = to - 2;
          while (k > from && css[k] === "\\") k--;
          closed = (to - 2 - k) % 2 === 0;
        }
        return { value: cssUnescape(css.slice(from + 1, closed ? to - 1 : to)), closed };
      }
      function cssImports(css) {
        const s = String(css ?? "");
        if (!s.includes("@")) return [];
        const toks = cssTokens(s);
        const out = [];
        for (let i = 0; i < toks.length; i++) {
          const t = toks[i];
          if (t.type !== "at" || cssUnescape(s.slice(t.from + 1, t.to)).toLowerCase() !== "import") continue;
          let j = i + 1;
          while (j < toks.length && isTrivia(toks[j].type)) j++;
          const tok = toks[j];
          if (!tok) {
            out.push({ from: t.from, to: toks[toks.length - 1].to, target: null });
            break;
          }
          let target;
          if (tok.type === "string") target = { type: "string", ...cssStringValue(s, tok.from, tok.to) };
          else if (tok.type === "ident") target = { type: "ident", value: cssUnescape(s.slice(tok.from, tok.to)), closed: true };
          else target = { type: tok.type, value: s.slice(tok.from, tok.to), closed: true };
          let k = j + 1;
          while (k < toks.length && isTrivia(toks[k].type)) k++;
          const to = toks[k]?.type === ";" ? toks[k].to : toks[k - 1].to;
          out.push({ from: t.from, to, target });
          i = j;
        }
        return out;
      }
      var isUrlSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
      function badUrlBody(s, from, to) {
        let spaced = false;
        for (let i = from; i < to; i++) {
          const c = s.charCodeAt(i);
          if (isUrlSpace(c)) {
            spaced = true;
            continue;
          }
          if (spaced || c === 34 || c === 39 || c === 40 || c <= 8 || c === 11 || c >= 14 && c <= 31 || c === 127) return true;
          if (c === 92 && i + 1 < to && (s.charCodeAt(i + 1) === 10 || s.charCodeAt(i + 1) === 13 || s.charCodeAt(i + 1) === 12)) return true;
        }
        return false;
      }
      function cssBadUrls(css) {
        const s = String(css ?? "");
        const out = [];
        eachCssToken(s, (type, from, to) => {
          if (type === "url" && isBadUrlToken(s, from, to)) out.push({ from, to });
        });
        return out;
      }
      function isBadUrlToken(css, from, to) {
        let open = css.indexOf("(", from) + 1;
        const end = css[to - 1] === ")" ? to - 1 : to;
        while (open < end && isUrlSpace(css.charCodeAt(open))) open++;
        return badUrlBody(css, open, end);
      }
      function cssUrls(css, from = 0, to) {
        const s = String(css ?? "");
        const toks = cssTokens(s, from, to);
        const out = [];
        for (let i = 0; i < toks.length; i++) {
          const t = toks[i];
          if (t.type === "url") {
            const open = s.indexOf("(", t.from) + 1;
            const close = s[t.to - 1] === ")" ? t.to - 1 : t.to;
            let rawFrom = open;
            let rawTo = close;
            while (rawFrom < rawTo && isWs(s[rawFrom])) rawFrom++;
            while (rawTo > rawFrom && isWs(s[rawTo - 1])) rawTo--;
            out.push({ from: t.from, to: t.to, value: cssUnescape(s.slice(rawFrom, rawTo)), quoted: false, rawFrom, rawTo });
          } else if (t.type === "function" && cssUnescape(s.slice(t.from, t.to - 1)).toLowerCase() === "url") {
            let j = i + 1;
            while (j < toks.length && toks[j].type === "ws") j++;
            if (toks[j]?.type !== "string") continue;
            const str = toks[j];
            let k = j + 1;
            while (k < toks.length && toks[k].type === "ws") k++;
            const end = toks[k]?.type === ")" ? toks[k].to : str.to;
            const { value, closed } = cssStringValue(s, str.from, str.to);
            out.push({ from: t.from, to: end, value, quoted: true, rawFrom: str.from + 1, rawTo: closed ? str.to - 1 : str.to });
            i = toks[k]?.type === ")" ? k : j;
          }
        }
        return out;
      }
      var isWs = (c) => c === " " || c === "	" || c === "\n" || c === "\r" || c === "\f";
      function rewriteCssUrls(css, fn) {
        const s = String(css ?? "");
        let out = "";
        let at = 0;
        for (const u of cssUrls(s)) {
          const next = fn(s.slice(u.rawFrom, u.rawTo), u);
          if (typeof next !== "string") continue;
          out += s.slice(at, u.rawFrom) + next;
          at = u.rawTo;
        }
        return at ? out + s.slice(at) : s;
      }
      function cssCommaParts(css, from = 0, to) {
        const s = String(css ?? "");
        const end = to === void 0 ? s.length : to;
        const parts = [];
        let depth = 0;
        let at = from;
        eachCssToken(s, (type, a, b) => {
          if (type === "(" || type === "[" || type === "function") depth++;
          else if ((type === ")" || type === "]") && depth > 0) depth--;
          else if (type === "," && depth === 0) {
            parts.push([at, a]);
            at = b;
          }
        }, from, end);
        parts.push([at, end]);
        return parts;
      }
      module.exports = { tokenWork, cssParser, eachCssToken, cssTokens, isTrivia, cssUnescape, cssStringValue, cssImports, cssBadUrls, isBadUrlToken, cssUrls, rewriteCssUrls, cssCommaParts };
    }
  });

  // <stdin>
  var stdin_exports = {};
  __export(stdin_exports, {
    captureSlideCanvas: () => captureSlideCanvas
  });

  // ../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/docs/src/lib/lastra/resize.ts
  var LANCZOS_LOBES = 3;
  function lanczosSinc(x) {
    if (x === 0) return 1;
    const p = Math.PI * x;
    return Math.sin(p) / p;
  }
  function lanczosWeights(srcLen, dstLen) {
    const scale = srcLen / dstLen;
    const stretch = Math.max(1, scale);
    const support = LANCZOS_LOBES * stretch;
    const out = new Array(dstLen);
    for (let i = 0; i < dstLen; i++) {
      const center = (i + 0.5) * scale;
      const first = Math.max(0, Math.floor(center - support));
      const last = Math.min(srcLen - 1, Math.ceil(center + support) - 1);
      const w = new Float32Array(last - first + 1);
      let sum = 0;
      for (let j = first; j <= last; j++) {
        const x = (j + 0.5 - center) / stretch;
        const v = Math.abs(x) < LANCZOS_LOBES ? lanczosSinc(x) * lanczosSinc(x / LANCZOS_LOBES) : 0;
        w[j - first] = v;
        sum += v;
      }
      if (sum !== 0) for (let k = 0; k < w.length; k++) w[k] /= sum;
      out[i] = { first, w };
    }
    return out;
  }
  function lanczosResize(src, sw, sh, dw, dh, strip = 64) {
    const readRows = typeof src === "function" ? src : (y, n) => src.subarray(y * sw * 4, (y + n) * sw * 4);
    const hx = lanczosWeights(sw, dw);
    const vy = lanczosWeights(sh, dh);
    const rows = /* @__PURE__ */ new Map();
    let block = null;
    let blockY = 0;
    let blockN = 0;
    const across = (y) => {
      let row = rows.get(y);
      if (row) return row;
      if (!block || y < blockY || y >= blockY + blockN) {
        blockY = y;
        blockN = Math.min(strip, sh - y);
        block = readRows(blockY, blockN);
      }
      const base = (y - blockY) * sw * 4;
      row = new Float32Array(dw * 4);
      for (let x = 0; x < dw; x++) {
        const { first, w } = hx[x];
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let k = 0; k < w.length; k++) {
          const p = base + (first + k) * 4;
          const al = block[p + 3] * w[k];
          r += block[p] * al;
          g += block[p + 1] * al;
          b += block[p + 2] * al;
          a += al;
        }
        const o = x * 4;
        row[o] = r;
        row[o + 1] = g;
        row[o + 2] = b;
        row[o + 3] = a;
      }
      rows.set(y, row);
      return row;
    };
    const out = new Uint8ClampedArray(dw * dh * 4);
    for (let y = 0; y < dh; y++) {
      const { first, w } = vy[y];
      for (const k of rows.keys()) if (k < first) rows.delete(k);
      const src0 = Array.from(w, (_v, k) => across(first + k));
      const o0 = y * dw * 4;
      for (let x = 0; x < dw * 4; x += 4) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let k = 0; k < w.length; k++) {
          const row = src0[k];
          const wk = w[k];
          r += row[x] * wk;
          g += row[x + 1] * wk;
          b += row[x + 2] * wk;
          a += row[x + 3] * wk;
        }
        const o = o0 + x;
        if (a >= 0.5) {
          out[o] = r / a;
          out[o + 1] = g / a;
          out[o + 2] = b / a;
        }
        out[o + 3] = a;
      }
    }
    return out;
  }

  // ../../../tmp/claude-0/s/066583792650/scratchpad/rev-9f8d521b/lib/core/slide-camera.mjs
  var import_css_ref_reader = __toESM(require_css_ref_reader(), 1);
  var import_css_token_readers = __toESM(require_css_token_readers(), 1);
  var import_css_tokens = __toESM(require_css_tokens(), 1);
  var { cssParser: cssRefParser } = import_css_tokens.default;
  var cssRefSpans = null;
  var spanMemo = /* @__PURE__ */ new Map();
  var SPAN_MEMO_MAX = 4;
  function cssUrlSpans(css) {
    const s = String(css);
    if (!s.includes("(")) return [];
    const hit = spanMemo.get(s);
    if (hit) return hit;
    cssRefSpans ??= import_css_ref_reader.default.makeCssRefSpans(cssRefParser, import_css_token_readers.default);
    const spans = cssRefSpans(s).filter((sp) => sp.kind === "url" && !sp.selector && import_css_ref_reader.default.isValidUrlToken(s.slice(sp.from, sp.to)));
    if (s.length > 4096) {
      if (spanMemo.size >= SPAN_MEMO_MAX) spanMemo.delete(spanMemo.keys().next().value);
      spanMemo.set(s, spans);
    }
    return spans;
  }
  var NS = "http://www.w3.org/1999/xhtml";
  var SVG_NS = "http://www.w3.org/2000/svg";
  var ROOT = "__lc-root";
  var BODY = "__lc-body";
  var cssCache = /* @__PURE__ */ new WeakMap();
  var ISOLATE = `.__lc-wrap{display:block!important;position:static!important;inset:auto!important;float:none!important;margin:0!important;padding:0!important;border:0!important;box-shadow:none!important;background:none!important;transform:none!important;translate:none!important;scale:none!important;rotate:none!important;zoom:1!important;width:auto!important;height:auto!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;overflow:visible!important;filter:none!important;backdrop-filter:none!important;opacity:1!important;clip-path:none!important;mask:none!important;outline:0!important;border-radius:0!important;contain:none!important;content-visibility:visible!important;aspect-ratio:auto!important;gap:0!important}`;
  var HAS_SCHEME = /^(?:[a-z][a-z0-9+.-]*:|#)/i;
  function absolutizeCssUrls(text, base) {
    let out = "";
    let at = 0;
    for (const sp of cssUrlSpans(text)) {
      const ref = sp.value.trim();
      if (!ref || HAS_SCHEME.test(ref)) continue;
      let abs;
      try {
        abs = new URL(ref, base).href;
      } catch {
        continue;
      }
      out += `${text.slice(at, sp.from)}url("${abs.replace(/["\\\n]/g, (c) => c === "\n" ? "%0A" : `\\${c}`)}")`;
      at = sp.to;
    }
    return at ? out + text.slice(at) : text;
  }
  var CSS_OPAQUE = /\/\*[\s\S]*?\*\/|"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"|'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'/g;
  function outsideCssStrings(css, rewrite) {
    let out = "";
    let last = 0;
    for (const m of css.matchAll(CSS_OPAQUE)) {
      out += rewrite(css.slice(last, m.index)) + m[0];
      last = m.index + m[0].length;
    }
    return out + rewrite(css.slice(last));
  }
  function repointRootSelectors(css) {
    return outsideCssStrings(
      css,
      (part) => part.replace(/:root\b/g, `.${ROOT}`).replace(/(^|[\s,{}>+~(])html\b(?![-\w])/g, `$1.${ROOT}`).replace(/(^|[\s,{}>+~(])body\b(?![-\w])/g, `$1.${BODY}`)
    );
  }
  function pseudoContentText(root) {
    const view = root?.ownerDocument?.defaultView;
    if (!view) return "";
    const parts = [];
    for (const el of [root, ...root.querySelectorAll("*")]) {
      for (const pseudo of ["::before", "::after", "::marker"]) {
        const content = view.getComputedStyle(el, pseudo).content;
        if (content && content !== "none" && content !== "normal") parts.push(content);
      }
    }
    return parts.join("\n");
  }
  var linkedText = /* @__PURE__ */ new WeakMap();
  function linkedSheetText(sheet) {
    const rules = sheet.cssRules;
    const hit = linkedText.get(sheet);
    if (hit && hit.n === rules.length) return hit.text;
    const text = Array.from(rules).map((r) => r.cssText).join("\n");
    linkedText.set(sheet, { n: rules.length, text });
    return text;
  }
  var blobSource = /* @__PURE__ */ new Map();
  async function readLinkedSources(doc) {
    const win = doc.defaultView;
    for (const sheet of Array.from(doc.styleSheets)) {
      const href = sheet.href || "";
      if (!href.startsWith("blob:") || linkedText.get(sheet)?.source) continue;
      try {
        let source = blobSource.get(href);
        if (source === void 0) {
          const r = await fetch(href);
          if (!r.ok) continue;
          const text = await r.text();
          const counted = new win.CSSStyleSheet();
          counted.replaceSync(text);
          source = { text, n: counted.cssRules.length };
          if (blobSource.size >= 4) blobSource.delete(blobSource.keys().next().value);
          blobSource.set(href, source);
        }
        if (sheet.cssRules.length === source.n) linkedText.set(sheet, { n: source.n, text: source.text, source: true });
      } catch {
      }
    }
  }
  function pageSource(doc) {
    const parts = [];
    for (const owner of doc.querySelectorAll("style")) parts.push(owner.textContent || "");
    for (const sheet of Array.from(doc.styleSheets)) {
      if (sheet.ownerNode && sheet.ownerNode.localName === "style") continue;
      try {
        parts.push(linkedSheetText(sheet));
      } catch {
      }
    }
    for (const sheet of Array.from(doc.adoptedStyleSheets || [])) parts.push(Array.from(sheet.cssRules).map((r) => r.cssText).join("\n"));
    return parts.join("\n");
  }
  function pageCss(doc) {
    const src = pageSource(doc);
    const hit = cssCache.get(doc);
    if (hit && hit.src === src) return hit.text;
    const text = repointRootSelectors(absolutizeCssUrls(src, doc.baseURI));
    cssCache.set(doc, { src, text });
    return text;
  }
  var PSEUDO_ELEMENT = /::[a-z-]+(?:\([^()]*\))?|:(?:before|after|first-line|first-letter)\b/gi;
  var SURE = new Set("is where not has empty first-child last-child only-child first-of-type last-of-type only-of-type nth-child nth-last-child nth-of-type nth-last-of-type hover active focus focus-visible focus-within".split(" "));
  var REWRITTEN = /src|href|style/i;
  var unsure = (part) => part.includes("\\") || [...part.matchAll(/:([\w-]*)/g)].some((m) => !SURE.has(m[1].toLowerCase())) || [...part.matchAll(/\[([^[\]]*)/g)].some((m) => REWRITTEN.test(m[1]));
  var GROUP_AT = /* @__PURE__ */ new Set(["@media", "@supports", "@container", "@layer"]);
  function ruleTree(css) {
    const top = [];
    const stack = [{ kids: top, node: null, depth: 0 }];
    let depth = 0;
    let start = -1;
    let at = null;
    let comments = [];
    const brackets = [];
    let readable = true;
    let keep = null;
    const reset = () => {
      start = -1;
      at = null;
      comments = [];
    };
    const selectorOf = (to) => {
      let out = "";
      let from = start;
      for (const [ca, cb] of comments) {
        out += css.slice(from, ca);
        from = cb;
      }
      return (out + css.slice(from, to)).trim();
    };
    import_css_tokens.default.eachCssToken(css, (type, a, b) => {
      if (type === "(" || type === "function") brackets.push(")");
      else if (type === "[") brackets.push("]");
      else if (type === brackets[brackets.length - 1]) brackets.pop();
      else if (brackets.length && (type === "{" || type === "}" || type === ";")) readable = false;
      if (!readable) return;
      if (keep) {
        if (type === "{") {
          depth++;
          if (keep.node.query) keep.node.query = null;
        } else if (type === "}" && --depth === keep.depth) {
          keep.node.to = b;
          stack[stack.length - 1].kids.push(keep.node);
          keep = null;
          reset();
        }
        return;
      }
      if (type === "comment") {
        if (start >= 0) comments.push([a, b]);
        return;
      }
      if (type === "ws") return;
      if (type === "at" && start < 0) {
        start = a;
        at = css.slice(a, b).toLowerCase();
        return;
      }
      if (type === ";" && at) {
        stack[stack.length - 1].kids.push({ from: start, to: b, at });
        reset();
        return;
      }
      if (type === "{") {
        if (start < 0) start = a;
        if (at && GROUP_AT.has(at)) {
          const node = { from: start, to: -1, at, open: b, kids: [] };
          stack[stack.length - 1].kids.push(node);
          depth++;
          stack.push({ kids: node.kids, node, depth });
          reset();
          return;
        }
        const selector = at ? "" : selectorOf(a);
        keep = { depth, node: at ? { from: start, to: -1, at } : { from: start, to: -1, query: queryOf(selector), needs: classesNeeded(selector) } };
        depth++;
        return;
      }
      if (type === "}") {
        const open = stack[stack.length - 1];
        if (open.node) {
          open.node.to = b;
          stack.pop();
          depth--;
          reset();
        } else if (start < 0) start = a;
        return;
      }
      if (start < 0) start = a;
    });
    if (!readable) return null;
    if (keep) {
      keep.node.to = css.length;
      stack[stack.length - 1].kids.push(keep.node);
    }
    return top;
  }
  function queryOf(selector) {
    let ask = true;
    let open = 0;
    const opened = (text) => text.split("(").length - text.split(")").length;
    const query = outsideCssStrings(repointRootSelectors(selector), (part) => {
      const bare = part.replace(PSEUDO_ELEMENT, (_name, at) => {
        ask &&= open + opened(part.slice(0, at)) === 0;
        return "";
      });
      open += opened(part);
      ask &&= !unsure(bare);
      return bare;
    });
    return ask ? query || "*" : null;
  }
  function classesNeeded(selector) {
    if (selector.includes("\\") || [...selector].some((ch) => ch.codePointAt(0) > 127)) return null;
    const parts = [];
    let depth = 0;
    let quote = "";
    let bare = "";
    const close = () => {
      const names = [];
      for (const m of bare.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.push(m[1]);
      parts.push(names);
      bare = "";
    };
    for (const c of selector) {
      if (quote) {
        if (c === quote) quote = "";
        continue;
      }
      if (c === '"' || c === "'") quote = c;
      else if (c === "(" || c === "[") depth++;
      else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
      else if (c === "," && depth === 0) close();
      else if (depth === 0) bare += c;
      else bare += " ";
    }
    close();
    return parts.some((p) => p.length) ? parts : null;
  }
  var treeMemo = /* @__PURE__ */ new Map();
  function ruleTreeOf(css) {
    if (!treeMemo.has(css)) {
      if (treeMemo.size >= 2) treeMemo.delete(treeMemo.keys().next().value);
      treeMemo.set(css, ruleTree(css));
    }
    return treeMemo.get(css);
  }
  function carried(css, node, from, to, key, base) {
    if (node[key]?.base !== base) node[key] = { base, text: repointRootSelectors(absolutizeCssUrls(css.slice(from, to), base)) };
    return node[key].text;
  }
  function keptText(css, nodes, used, base) {
    let out = "";
    for (const n of nodes) {
      if (n.query !== void 0) {
        if (used(n)) out += `${carried(css, n, n.from, n.to, "out", base)}
`;
      } else if (n.kids) {
        const inner = keptText(css, n.kids, used, base);
        if (inner || n.at === "@layer") out += `${carried(css, n, n.from, n.open, "head", base)}
${inner}}
`;
      } else out += `${carried(css, n, n.from, n.to, "out", base)}
`;
    }
    return out;
  }
  function slideCss(doc, picture) {
    const present = /* @__PURE__ */ new Set();
    for (const el of picture.querySelectorAll("[class]")) for (const c of el.classList) present.add(c);
    const used = ({ query, needs }) => {
      if (query === null) return true;
      if (needs?.every((names) => names.some((c) => !present.has(c)))) return false;
      try {
        return picture.matches(query) || !!picture.querySelector(query);
      } catch {
        return true;
      }
    };
    const src = pageSource(doc);
    try {
      const tree = ruleTreeOf(src);
      return tree && keptText(src, tree, used, doc.baseURI);
    } catch {
      return null;
    }
  }
  function withAttributes(el, attributes) {
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
    return el;
  }
  function ancestorCopy(e, doc) {
    if (e === doc.documentElement) return wrapperOf(e, ROOT, doc);
    if (e === doc.body) return wrapperOf(e, BODY, doc);
    const node = doc.createElementNS(NS, e.localName);
    for (const a of Array.from(e.attributes)) {
      try {
        node.setAttribute(a.name, a.value);
      } catch {
      }
    }
    node.setAttribute("class", e.hasAttribute("class") ? `__lc-wrap ${e.getAttribute("class")}` : "__lc-wrap");
    return node;
  }
  function pictureOf(section, clone, w, h) {
    const doc = section.ownerDocument;
    const chain = [];
    for (let e = section.parentElement; e; e = e.parentElement) chain.unshift(e);
    const wraps = chain.map((e) => ancestorCopy(e, doc));
    wraps.forEach((node, i) => {
      if (i) wraps[i - 1].appendChild(node);
    });
    const top = wraps[0] ?? doc.createElementNS(NS, "div");
    const tip = wraps[wraps.length - 1] ?? top;
    tip.appendChild(clone);
    const style = doc.createElementNS(NS, "style");
    top.insertBefore(style, top.firstChild);
    for (const s of doc.querySelectorAll("svg")) {
      if (s.closest("section") || !s.querySelector(":scope > defs")) continue;
      top.insertBefore(s.cloneNode(true), style.nextSibling);
    }
    const picture = withAttributes(doc.createElementNS(SVG_NS, "svg"), { width: w, height: h });
    picture.appendChild(withAttributes(doc.createElementNS(SVG_NS, "foreignObject"), { x: 0, y: 0, width: "100%", height: "100%" })).appendChild(top);
    return { picture, top, style };
  }
  var REMOTE = /^(?:file|blob|https?):/i;
  function fontFaceRules(css) {
    const out = [];
    const open = /@font-face\s*\{/g;
    for (let m = open.exec(css); m; m = open.exec(css)) {
      const close = css.indexOf("}", open.lastIndex);
      if (close === -1) break;
      out.push({ start: m.index, end: close + 1, text: css.slice(m.index, close + 1) });
      open.lastIndex = close + 1;
    }
    return out;
  }
  function replaceFontFaces(css, fn) {
    let out = "";
    let from = 0;
    for (const r of fontFaceRules(css)) {
      out += css.slice(from, r.start) + fn(r.text);
      from = r.end;
    }
    return out + css.slice(from);
  }
  function replaceVarRefs(value, fn) {
    const name = /\s*(--[\w-]+)\s*/y;
    let out = "";
    let from = 0;
    let close = -2;
    let i = value.indexOf("var(");
    while (i !== -1) {
      name.lastIndex = i + 4;
      const m = name.exec(value);
      let end = -1;
      if (m) {
        const j = name.lastIndex;
        if (value[j] === ")") end = j + 1;
        else if (value[j] === ",") {
          if (close !== -1 && close < j) close = value.indexOf(")", j);
          if (close !== -1) end = close + 1;
        }
      }
      if (end === -1) {
        i = value.indexOf("var(", i + 1);
        continue;
      }
      out += value.slice(from, i) + fn(m[1]);
      from = end;
      i = value.indexOf("var(", end);
    }
    return out + value.slice(from);
  }
  var FACE_ADDRESS = /\\|(?:file|blob|https?):/i;
  function addressableCss(css) {
    return replaceFontFaces(css, (face) => FACE_ADDRESS.test(face) ? face : "");
  }
  function unusedRangeFaceUrls(css, text) {
    const out = /* @__PURE__ */ new Set();
    const cps = Array.from(String(text), (c) => c.codePointAt(0));
    for (const face of fontFaceRules(css)) {
      if (!FACE_ADDRESS.test(face.text)) continue;
      const range = face.text.match(/unicode-range\s*:\s*([^;}]+)/i);
      if (!range) continue;
      const ranges = range[1].split(",").map((r) => {
        const [a, b] = r.trim().replace(/^u\+/i, "").split("-");
        const lo = Number.parseInt(a, 16);
        return [lo, b ? Number.parseInt(b, 16) : lo];
      });
      if (cps.some((cp) => ranges.some(([lo, hi]) => cp >= lo && cp <= hi))) continue;
      for (const sp of cssUrlSpans(face.text)) if (REMOTE.test(sp.value)) out.add(sp.value);
    }
    return out;
  }
  function withoutFontFaces(css, families) {
    const names = new Set(families.map((f) => f.trim().replace(/^['"]|['"]$/g, "").toLowerCase()).filter(Boolean));
    if (!names.size) return css;
    return replaceFontFaces(css, (face) => {
      const family = face.match(/font-family\s*:\s*([^;}]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g, "").toLowerCase();
      return family && names.has(family) ? "" : face;
    });
  }
  function onlyUsedFontFaces(css, used) {
    if (!used) return css;
    return replaceFontFaces(css, (face) => {
      const family = face.match(/font-family\s*:\s*([^;}]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g, "").toLowerCase();
      return !family || used.has(family) ? face : "";
    });
  }
  function pseudoElementFamilies(css, lookup) {
    const families = [];
    let unresolved = false;
    const PSEUDO = /::[a-z-]+|:(?:before|after|first-line|first-letter)\b/i;
    for (let i = 0; i < css.length; i++) {
      const c = css.charCodeAt(i);
      if (c === 123) {
        const selectorStart = css.lastIndexOf("}", i - 1);
        const selector = css.slice(Math.max(selectorStart, css.lastIndexOf("{", i - 1)) + 1, i);
        const close = css.indexOf("}", i);
        const nested = css.indexOf("{", i + 1);
        if (close === -1) break;
        if (nested !== -1 && nested < close) continue;
        if (selector.length < 2e3 && PSEUDO.test(selector)) {
          const body = css.slice(i + 1, close);
          if (/(?:^|[;\s])font\s*:/i.test(body)) unresolved = true;
          for (const m of body.matchAll(/font-family\s*:\s*([^;}]+)/gi)) {
            const value = replaceVarRefs(
              m[1].replace(/!\s*important/gi, "").replace(/\\\s/g, " "),
              (name) => {
                const got = String(lookup(name) || "").trim();
                if (!got) unresolved = true;
                return got;
              }
            );
            families.push(value);
          }
        }
        i = close;
      }
    }
    return { families, unresolved };
  }
  function familiesDrawnBy(section, css) {
    const win = section.ownerDocument.defaultView;
    const used = /* @__PURE__ */ new Set();
    const note = (stack) => {
      for (const f of String(stack || "").split(",")) {
        const name = f.trim().replace(/^['"]|['"]$/g, "").toLowerCase();
        if (name) used.add(name);
      }
    };
    const seen = /* @__PURE__ */ new Set();
    for (const el of [section, ...section.querySelectorAll("*")]) {
      const stack = win.getComputedStyle(el).fontFamily;
      if (!seen.has(stack)) {
        seen.add(stack);
        note(stack);
      }
    }
    const lookup = (name) => win.getComputedStyle(section).getPropertyValue(name);
    const { families, unresolved } = pseudoElementFamilies(css, lookup);
    if (unresolved) return null;
    for (const f of families) note(f);
    return used;
  }
  var FACE_KEY_PROPS = [/font-family\s*:\s*([^;}]+)/i, /font-weight\s*:\s*([^;}]+)/i, /font-style\s*:\s*([^;}]+)/i, /font-stretch\s*:\s*([^;}]+)/i, /unicode-range\s*:\s*([^;}]+)/i];
  function faceKey(face) {
    return FACE_KEY_PROPS.map((re) => face.match(re)?.[1]?.trim().replace(/^['"]|['"]$/g, "").toLowerCase() ?? "").join("|");
  }
  function withoutDuplicateFaces(pageText, hostText) {
    if (!hostText) return pageText;
    const host = new Set(fontFaceRules(hostText).map((r) => faceKey(r.text)));
    return replaceFontFaces(pageText, (face) => host.has(faceKey(face)) ? "" : face);
  }
  function fontFaceFamilies(css) {
    const out = /* @__PURE__ */ new Set();
    for (const r of fontFaceRules(css)) {
      const family = r.text.match(/font-family\s*:\s*([^;}]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g, "").toLowerCase();
      if (family) out.add(family);
    }
    return [...out];
  }
  var FIRST_LINE_OR_LETTER = /:first-(?:line|letter)/i;
  function withoutHostFamilies(pageText, hostText, isVendored) {
    const deduped = withoutDuplicateFaces(pageText, hostText);
    if (!hostText || FIRST_LINE_OR_LETTER.test(pageText)) return deduped;
    const families = new Set(fontFaceFamilies(hostText));
    return replaceFontFaces(deduped, (face) => {
      const family = face.match(/font-family\s*:\s*([^;}]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g, "").toLowerCase();
      if (!family || !families.has(family)) return face;
      const urls = cssUrlSpans(face).map((sp) => sp.value);
      return urls.length && urls.every((u) => isVendored(u)) ? "" : face;
    });
  }
  function pageFontSheet(pageText, fontCss, hostFamilies) {
    return typeof hostFamilies === "function" ? withoutHostFamilies(pageText, fontCss, hostFamilies) : withoutDuplicateFaces(pageText, fontCss);
  }
  function urlSwap(data, escaped = false) {
    if (!data.size) return null;
    const to = new Map([...data].map(([u, d]) => [u, d ?? "data:,"]));
    const alternatives = [...to.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const re = new RegExp(alternatives.join("|"), "g");
    const literal = (css) => css.replace(re, (hit) => to.get(hit));
    if (!escaped) return literal;
    return (css) => {
      let out = "";
      let at = 0;
      for (const sp of cssUrlSpans(css)) {
        const d = to.get(sp.value);
        if (d === void 0) continue;
        out += `${css.slice(at, sp.from)}url("${d.replace(/["\\\n]/g, encodeURIComponent)}")`;
        at = sp.to;
      }
      return literal(at ? out + css.slice(at) : css);
    };
  }
  var FONT_URL = /\.(?:woff2?|ttf|otf|eot)(?:[?#]|$)/i;
  var XML_ILLEGAL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/;
  function stripXmlIllegal(text) {
    if (!XML_ILLEGAL.test(text)) return text;
    let out = "";
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      let bad = c < 32 && c !== 9 && c !== 10 && c !== 13 || c === 65534 || c === 65535;
      if (!bad && c >= 55296 && c <= 56319) {
        const next = text.charCodeAt(i + 1);
        if (next >= 56320 && next <= 57343) i++;
        else bad = true;
      } else if (!bad && c >= 56320 && c <= 57343) bad = true;
      if (bad) {
        out += text.slice(from, i);
        from = i + 1;
      }
    }
    return from === 0 ? text : out + text.slice(from);
  }
  async function inlineAll(urls, toDataUri, onImageError) {
    const out = /* @__PURE__ */ new Map();
    for (const url of urls) {
      try {
        out.set(url, await toDataUri(url));
      } catch (err) {
        out.set(url, null);
        if (onImageError && !FONT_URL.test(url)) onImageError(url, err);
      }
    }
    return out;
  }
  function wrapperOf(src, cls, doc) {
    const el = doc.createElementNS(NS, "div");
    for (const a of Array.from(src.attributes)) {
      if (a.name === "class" || a.name === "id") continue;
      try {
        el.setAttribute(a.name, a.value);
      } catch {
      }
    }
    el.setAttribute("class", `${cls} __lc-wrap ${src.getAttribute("class") || ""}`.trim());
    return el;
  }
  var RESAMPLE_MIN_RATIO = 2;
  function splitCssList(value) {
    const out = [];
    let depth = 0;
    let quote = "";
    let from = 0;
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
      else if (c === "," && depth === 0) {
        out.push(value.slice(from, i).trim());
        from = i + 1;
      }
    }
    out.push(value.slice(from).trim());
    return out;
  }
  function layerUrl(layer) {
    const spans = cssUrlSpans(layer);
    return spans.length === 1 && spans[0].from === 0 && spans[0].to === layer.length ? spans[0].value : null;
  }
  function backgroundScale(size, bw, bh, nw, nh) {
    if (!(nw > 0 && nh > 0)) return null;
    if (size === "cover") return Math.max(bw / nw, bh / nh);
    if (size === "contain") return Math.min(bw / nw, bh / nh);
    const parts = size.split(/\s+/);
    const len = (p, box) => p === "auto" ? null : p.endsWith("%") ? parseFloat(p) / 100 * box : p.endsWith("px") ? parseFloat(p) : Number.NaN;
    const dw = len(parts[0], bw);
    const dh = len(parts[1] ?? "auto", bh);
    if (Number.isNaN(dw) || Number.isNaN(dh)) return null;
    if (dw == null && dh == null) return 1;
    return Math.max(dw == null ? 0 : dw / nw, dh == null ? 0 : dh / nh);
  }
  function objectFitScale(fit, bw, bh, nw, nh) {
    if (!(nw > 0 && nh > 0)) return null;
    if (fit === "none") return 1;
    if (fit === "contain") return Math.min(bw / nw, bh / nh);
    if (fit === "scale-down") return Math.min(1, bw / nw, bh / nh);
    return Math.max(bw / nw, bh / nh);
  }
  function drawnPictureUses(section, w) {
    const win = section.ownerDocument.defaultView;
    const sr = section.getBoundingClientRect();
    const unit = sr.width > 0 ? w / sr.width : 1;
    const uses = [];
    [section, ...section.querySelectorAll("*")].forEach((el, index) => {
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return;
      const bw = r.width * unit;
      const bh = r.height * unit;
      const cs = win.getComputedStyle(el);
      if (cs.imageRendering === "pixelated" || cs.imageRendering === "crisp-edges") return;
      if (el.localName === "img") {
        const url = el.currentSrc || el.src;
        const fit = cs.objectFit;
        if (url) uses.push({ index, attr: "src", url, scaleOf: (nw, nh) => objectFitScale(fit, bw, bh, nw, nh) });
        return;
      }
      if (!cs.backgroundImage || cs.backgroundImage === "none") return;
      const layers = splitCssList(cs.backgroundImage);
      const sizes = splitCssList(cs.backgroundSize);
      const attach = splitCssList(cs.backgroundAttachment);
      const repeat = splitCssList(cs.backgroundRepeat);
      layers.forEach((layer, i) => {
        const url = layerUrl(layer);
        if (!url) return;
        if (attach[i % attach.length] === "fixed" || /\bround\b/.test(repeat[i % repeat.length])) return;
        const size = sizes[i % sizes.length];
        uses.push({ index, attr: "style", url, scaleOf: (nw, nh) => backgroundScale(size, bw, bh, nw, nh) });
      });
    });
    return uses;
  }
  var RESAMPLE_STRIP = 64;
  function resamplePicture(img, nw, nh, tw, th, doc) {
    const scratch = doc.createElement("canvas");
    scratch.width = nw;
    scratch.height = Math.min(RESAMPLE_STRIP, nh);
    const sg = scratch.getContext("2d", { willReadFrequently: true });
    sg.imageSmoothingEnabled = false;
    const readRows = (y, n) => {
      sg.clearRect(0, 0, nw, scratch.height);
      sg.drawImage(img, 0, y, nw, n, 0, 0, nw, n);
      return sg.getImageData(0, 0, nw, n).data;
    };
    const pixels = lanczosResize(readRows, nw, nh, tw, th, scratch.height);
    scratch.width = 0;
    scratch.height = 0;
    const out = doc.createElement("canvas");
    out.width = tw;
    out.height = th;
    out.getContext("2d").putImageData(new ImageData(pixels, tw, th), 0, 0);
    return out;
  }
  function decodePicture(url, doc) {
    return new Promise((resolve, reject) => {
      const img = doc.createElement("img");
      img.onload = () => img.decode().then(() => resolve(img), () => resolve(img));
      img.onerror = reject;
      img.src = url;
    });
  }
  var SHRUNK_MEMO = /* @__PURE__ */ new Map();
  var SHRUNK_MEMO_MAX = 6;
  async function picturesAtDrawnSize(section, w, scale, dataOf) {
    const doc = section.ownerDocument;
    const byData = /* @__PURE__ */ new Map();
    for (const use of drawnPictureUses(section, w)) {
      const data = use.url.startsWith("data:") ? use.url : dataOf(use.url);
      if (!data || /^data:image\/svg/i.test(data)) continue;
      if (!byData.has(data)) byData.set(data, []);
      byData.get(data).push(use);
    }
    const out = [];
    for (const [data, uses] of byData) {
      try {
        const img = await decodePicture(data, doc);
        const nw = img.naturalWidth;
        const nh = img.naturalHeight;
        const k = Math.max(...uses.map((u) => u.scaleOf(nw, nh) ?? Number.POSITIVE_INFINITY));
        if (!Number.isFinite(k) || k <= 0) continue;
        const tw = Math.ceil(nw * k * scale);
        const th = Math.ceil(nh * k * scale);
        if (nw < tw * RESAMPLE_MIN_RATIO || nh < th * RESAMPLE_MIN_RATIO) continue;
        const key = `${tw}x${th}:${data}`;
        let to = SHRUNK_MEMO.get(key);
        if (!to) {
          const canvas = resamplePicture(img, nw, nh, tw, th, doc);
          to = canvas.toDataURL("image/png");
          canvas.width = 0;
          canvas.height = 0;
          SHRUNK_MEMO.set(key, to);
          while (SHRUNK_MEMO.size > SHRUNK_MEMO_MAX) SHRUNK_MEMO.delete(SHRUNK_MEMO.keys().next().value);
        }
        out.push({
          from: data,
          to,
          uses: uses.map(({ index, attr }) => ({ index, attr }))
        });
      } catch {
      }
    }
    return out;
  }
  var scaledShadowProbe = null;
  async function probeShadowAt2x(viaBitmap) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="${NS}" style="padding:2px"><div style="width:80px;height:40px;background:#fff;box-shadow:6px 8px 0 -1px #000"></div></div></foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = 120;
    const g = c.getContext("2d");
    if (viaBitmap) {
      const bm = await createImageBitmap(img, { resizeWidth: 240, resizeHeight: 120, resizeQuality: "high" });
      g.drawImage(bm, 0, 0);
      bm.close();
    } else {
      g.scale(2, 2);
      g.drawImage(img, 0, 0, 120, 60);
    }
    return g.getImageData(80, 92, 1, 1).data[3] > 128;
  }
  function scaledDrawDropsShadow() {
    scaledShadowProbe ??= (async () => {
      try {
        if (typeof createImageBitmap !== "function") return false;
        if (await probeShadowAt2x(false)) return false;
        return await probeShadowAt2x(true);
      } catch {
        return false;
      }
    })();
    return scaledShadowProbe;
  }
  function swapData(text, from, to) {
    return text?.includes(from) ? text.split(from).join(to) : text;
  }
  var LINK_LOOK = ["color", "text-decoration-line", "text-decoration-color", "text-decoration-style", "text-decoration-thickness", "text-underline-offset"];
  function keepLinkLook(live, copies) {
    for (let i = 0; i < live.length; i++) {
      const el = live[i];
      if (el.localName !== "a" || !copies[i]) continue;
      let isLink = false;
      try {
        isLink = el.matches(":any-link");
      } catch {
        isLink = el.hasAttribute("href");
      }
      if (!isLink) continue;
      const cs = el.ownerDocument.defaultView.getComputedStyle(el);
      for (const p of LINK_LOOK) copies[i].style.setProperty(p, cs.getPropertyValue(p));
    }
  }
  async function captureSlideCanvas(section, { scale = 1, ...opts } = {}) {
    return (await captureSlideCanvases(section, [scale], opts))[0];
  }
  async function captureSlideCanvases(section, scales, opts = {}) {
    const { face = "screen", fontCss = "", toDataUri = null, onImageError = null, opaque = false, settle = null, hostFamilies = null, sheet: rulesFrom = "slide" } = opts;
    const doc = section.ownerDocument;
    const w = section.offsetWidth || section.getBoundingClientRect().width;
    const h = section.offsetHeight || section.getBoundingClientRect().height;
    const clone = section.cloneNode(true);
    const cloneEls = [clone, ...clone.querySelectorAll("*")];
    keepLinkLook([section, ...section.querySelectorAll("*")], cloneEls);
    if (face === "export") clone.classList.add("feybon-exporting");
    clone.style.transform = "none";
    clone.style.margin = "0";
    const liveCanvases = section.querySelectorAll("canvas");
    clone.querySelectorAll("canvas").forEach((c, i) => {
      try {
        const img2 = doc.createElementNS(NS, "img");
        img2.setAttribute("src", liveCanvases[i].toDataURL("image/png"));
        img2.setAttribute("style", c.getAttribute("style") || "");
        img2.setAttribute("class", c.getAttribute("class") || "");
        c.replaceWith(img2);
      } catch {
      }
    });
    const need = /* @__PURE__ */ new Set();
    const note = (u) => {
      if (u && REMOTE.test(u)) need.add(u);
    };
    const imgJobs = [];
    const livePics = section.querySelectorAll("img");
    clone.querySelectorAll("img").forEach((img2, i) => {
      const live = livePics[i];
      const abs = live && (live.currentSrc || live.src) || "";
      img2.removeAttribute("srcset");
      img2.removeAttribute("sizes");
      img2.removeAttribute("loading");
      if (abs && !abs.startsWith("data:")) {
        note(abs);
        imgJobs.push([img2, abs, "src"]);
      } else if (abs) img2.setAttribute("src", abs);
    });
    const liveSvgPics = section.querySelectorAll("image");
    clone.querySelectorAll("image").forEach((el, i) => {
      const live = liveSvgPics[i];
      const abs = live && (live.href?.baseVal ? new URL(live.href.baseVal, doc.baseURI).href : "");
      if (abs && !abs.startsWith("data:")) {
        note(abs);
        imgJobs.push([el, abs, el.hasAttribute("xlink:href") ? "xlink:href" : "href"]);
      }
    });
    for (const src of clone.querySelectorAll("picture source")) src.remove();
    const liveVideos = section.querySelectorAll("video");
    clone.querySelectorAll("video").forEach((v, i) => {
      const abs = liveVideos[i]?.poster || "";
      const img2 = doc.createElementNS(NS, "img");
      img2.setAttribute("alt", "");
      img2.setAttribute("class", v.getAttribute("class") || "");
      img2.setAttribute("style", `${v.getAttribute("style") || ""};object-fit:${liveVideos[i] ? doc.defaultView.getComputedStyle(liveVideos[i]).objectFit : "contain"}`);
      if (abs && !abs.startsWith("data:")) {
        note(abs);
        imgJobs.push([img2, abs, "src"]);
      } else if (abs) img2.setAttribute("src", abs);
      v.replaceWith(img2);
    });
    for (const el of [clone, ...clone.querySelectorAll("[style]")]) {
      const st = el.getAttribute("style");
      if (st?.includes("(")) el.setAttribute("style", absolutizeCssUrls(st, doc.baseURI));
    }
    clone.querySelectorAll("style").forEach((st) => {
      if (st.textContent.includes("(")) st.textContent = absolutizeCssUrls(st.textContent, doc.baseURI);
    });
    const omit = (doc.documentElement.getAttribute("data-feybon-omit-fonts") || "").split(",");
    await readLinkedSources(doc);
    const { picture, top, style } = pictureOf(section, clone, w, h);
    const ownCss = rulesFrom === "slide" ? slideCss(doc, picture) : null;
    const pageText = pageFontSheet(ownCss ?? pageCss(doc), fontCss, hostFamilies);
    const rawSheet = withoutFontFaces(pageText + (fontCss ? `
${fontCss}` : ""), omit);
    const sheetText = onlyUsedFontFaces(rawSheet, familiesDrawnBy(section, rawSheet));
    const unused = unusedRangeFaceUrls(sheetText, `${clone.textContent || ""}
${pseudoContentText(section)}`);
    const cssAt = [addressableCss(sheetText)];
    for (const el of [clone, ...clone.querySelectorAll("[style]")]) cssAt.push(el.getAttribute("style") || "");
    for (const st of clone.querySelectorAll("style")) cssAt.push(st.textContent || "");
    let escapedAddress = false;
    cssAt.forEach((css, i) => {
      for (const sp of cssUrlSpans(css)) {
        if (i === 0 && unused.has(sp.value)) continue;
        if (!REMOTE.test(sp.value)) continue;
        note(sp.value);
        if (!css.slice(sp.from, sp.to).includes(sp.value)) escapedAddress = true;
      }
    });
    const data = toDataUri ? await inlineAll(need, toDataUri, onImageError) : /* @__PURE__ */ new Map();
    if (!toDataUri) {
      for (const u of need) if (onImageError) onImageError(u);
    }
    const shrunk = await picturesAtDrawnSize(section, w, scales[0], (u) => data.get(u));
    for (const scale of scales.slice(1)) {
      if (shrunk.length || (await picturesAtDrawnSize(section, w, scale, (u) => data.get(u))).length) {
        const canvases2 = [];
        for (const one of scales) canvases2.push(...await captureSlideCanvases(section, [one], { ...opts, onImageError: null }));
        return canvases2;
      }
    }
    for (const [el, abs, attr] of imgJobs) {
      const d = data.get(abs);
      if (d) el.setAttribute(attr, d);
      else {
        el.removeAttribute(attr);
        el.setAttribute("style", `${el.getAttribute("style") || ""};visibility:hidden`);
      }
    }
    const swap = urlSwap(data, escapedAddress);
    let sheet = sheetText;
    if (swap) {
      sheet = swap(sheetText);
      for (const el of [clone, ...clone.querySelectorAll("[style]")]) {
        const st = el.getAttribute("style");
        if (st) el.setAttribute("style", swap(st));
      }
      clone.querySelectorAll("style").forEach((st) => {
        st.textContent = swap(st.textContent);
      });
    }
    for (const { from, to, uses } of shrunk) {
      for (const { index, attr } of uses) {
        const el = cloneEls[index];
        const v = el?.getAttribute(attr);
        if (v) el.setAttribute(attr, swapData(v, from, to));
      }
    }
    style.textContent = `${sheet}
${ISOLATE}`;
    const svg = stripXmlIllegal(new XMLSerializer().serializeToString(picture));
    const img = new Image();
    img.src = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(new Blob([svg], { type: "image/svg+xml" }));
    });
    await img.decode();
    const dropsShadow = scales.some((scale) => scale !== 1) && await scaledDrawDropsShadow();
    const drawSlideAt = (scale) => {
      const canvas = doc.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const g = canvas.getContext("2d");
      if (opaque) {
        const win = doc.defaultView;
        const clear = (c) => !c || c === "transparent" || /^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(c);
        const bg = [doc.body, doc.documentElement].map((e) => win.getComputedStyle(e).backgroundColor).find((c) => !clear(c));
        g.fillStyle = bg || "#fff";
        g.fillRect(0, 0, canvas.width, canvas.height);
      }
      if (dropsShadow && scale !== 1) {
        return createImageBitmap(img, { resizeWidth: canvas.width, resizeHeight: canvas.height, resizeQuality: "high" }).then((bm) => {
          g.drawImage(bm, 0, 0);
          bm.close();
          g.getImageData(0, 0, 1, 1);
          return canvas;
        });
      }
      g.scale(canvas.width / w, canvas.height / h);
      g.drawImage(img, 0, 0, w, h);
      g.getImageData(0, 0, 1, 1);
      return canvas;
    };
    const canvases = [];
    for (const scale of scales) canvases.push(await (settle ? settle(svg, () => drawSlideAt(scale)) : drawSlideAt(scale)));
    return canvases;
  }
  return __toCommonJS(stdin_exports);
})();
