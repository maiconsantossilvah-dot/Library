// Bytes after HTTP decoding and SHA-256 (base64). Revisions are immutable.
const cdn = "https://cdn.jsdelivr.net/npm/";
const transformers = cdn + "@huggingface/transformers@3.8.1/dist/";
const files = {
  tess: [
    cdn + "tesseract.js-core@6.0.0/tesseract-core-lstm.wasm.js",
    3954181,
    "d1o1328q4QDgJglEPmvVyvzQeYPdYXVFTKSkMqdzBoc=",
  ],
  transformers: [
    transformers + "transformers.min.js",
    888173,
    "qlACtw54l5jaJj9fmcYr0+j80MEZJYpJPEDBgGSDZfo=",
  ],
  wasm: [
    transformers + "ort-wasm-simd-threaded.jsep.wasm",
    21596019,
    "xGZV6KlK/EUzjUyyuEBHX4jlAS1SRQmRblBQecAL+jk=",
  ],
};
const languages = {
  chi_sim: [1718768, "uKI/EMfeUAiR60WKitycxYq38kLwi30Un16a6krV23w="],
  chi_sim_vert: [1706654, "NbLwGq5mQq3vgnDlD1RYPM75783yGnRSW28FlL/oTiQ="],
  chi_tra: [1656239, "Ef4mENqwXYqIDQLxk85wID9MS74GG5h9VSmiwDiiJ0M="],
  chi_tra_vert: [1645318, "GQRJgv3P3EiaGtMPyhsKc9Ws94LJoBRuctdv2+etNEI="],
  eng: [2952873, "RbTLNGckrBd08cNvQvGCuIe82yjr5j5v/5CsQfP8/5E="],
  jpn: [2030256, "K2Pr+/FITeSgjOU7Ke+YocF2WKk8vTistmXX0xbQvog="],
  jpn_vert: [2022755, "Ok9N+N+PUPM4n+DaEFAu/87Tj673Y9jlQBQr3Jt3Awg="],
  kor: [1572336, "eMISdqsUybtzTYO+EFXZ/lRppOfpd8Ua04W+VzfmESY="],
};
for (const [lang, record] of Object.entries(languages)) {
  files[lang] = [
    cdn +
      `@tesseract.js-data/${lang}@1.0.0/4.0.0_best_int/${lang}.traineddata.gz`,
    ...record,
  ];
}

export const models = {
  "opus-mt-en-ROMANCE": {
    revision: "9d2ba69ac80c8e8453c3d9a1e2323a0e7b8ca3cd",
    assets: {
      "config.json": [1508, "3E9vn/u/EZb/noMp5WZv4ZCu8bHGgGZJ2GuWK5veKSw="],
      "generation_config.json": [
        293,
        "t0O6q7faTBovGf5Vi9a0wMfDsHYvy1ynpI/losIhmAM=",
      ],
      "onnx/decoder_model_merged_quantized.onnx": [
        60212804,
        "tfbUQtp/pp+dUA35A3PS/cpPeZxDaWtBiINTtcPI6xM=",
      ],
      "onnx/encoder_model_quantized.onnx": [
        52899742,
        "tN39kzi6PXxrnC0UEO2U+34GdBImkYzvYUgDEQG70Bk=",
      ],
      "tokenizer.json": [
        6117691,
        "Mcq71+OFfyG83iZrDoRYXvMoITOszkLTdl6PMctfQEA=",
      ],
      "tokenizer_config.json": [
        503,
        "Zm0JG98JTUdqrGC2Re/X0YysRoUQ9ccbMnt66TcSbgU=",
      ],
    },
  },
  "opus-mt-ja-en": {
    revision: "1a906cfaaf7c8f4193f67f5885c082aa6dbd9d16",
    assets: {
      "config.json": [1376, "01R28dOFiIP+7Gflpj3cOHRSpw/anI4m25nHGqKtajQ="],
      "generation_config.json": [
        293,
        "7RvCGTIQyiptycFE6niZNv7YonET4BAQ2OWR9F8jiRI=",
      ],
      "onnx/decoder_model_merged_quantized.onnx": [
        58001744,
        "swTQAU5OFXVDe2r5VGe2y1RAXZI3Mtg1kRO9bbvuk8A=",
      ],
      "onnx/encoder_model_quantized.onnx": [
        50705822,
        "NFJisWvN2hRosPM4DBErfOefcxF2tLHSH27dWyrg0lw=",
      ],
      "tokenizer.json": [
        5991485,
        "dw/yhVQ3z0Tx8RBVDFqdyncyU6Fnrqw2B2sgc9JZqjs=",
      ],
      "tokenizer_config.json": [
        280,
        "QU6efiSSuV+oDyTMspVkXTXE3Qp01++LiYIMDH6Ow1Y=",
      ],
    },
  },
  "opus-mt-ko-en": {
    revision: "d9fa1ac6008242100fecb4fff9b0a5917a1be81f",
    assets: {
      "config.json": [1389, "gmAIDbSBQTKK4Zjt4rJUg/pKb0bcKFl4TW4hwYiGXkM="],
      "generation_config.json": [
        293,
        "jcKf7w/oIQn5TvPC5upr3tMhXTV7Imw0z3tGMHJnZsk=",
      ],
      "onnx/decoder_model_merged_quantized.onnx": [
        60212803,
        "4TFzJlOm087EKotl+IRJgAQrA2vaypMURrxLNTC8NQY=",
      ],
      "onnx/encoder_model_quantized.onnx": [
        52899741,
        "IQ4dLLW0V83u/+KICZzJ0d+fE8Ndw9Of3kuiUq+Hc4A=",
      ],
      "tokenizer.json": [
        6487044,
        "FHpB7dYrCMeb6M/m0xAq0Z2KlkrAYbS9aECsRdARIBE=",
      ],
      "tokenizer_config.json": [
        282,
        "PfMnsBPh/Rp8dCOjxSHTJcsOZBBE9c7W0uxEq4EbTw4=",
      ],
    },
  },
  "opus-mt-zh-en": {
    revision: "39d480d52a9ea3065a1f117adfe4dbc55de10e6f",
    assets: {
      "config.json": [1389, "KT0xj85B2/BBFOrEUDe7iKMtfE7iEBGnXiSouYykWtE="],
      "generation_config.json": [
        293,
        "jcKf7w/oIQn5TvPC5upr3tMhXTV7Imw0z3tGMHJnZsk=",
      ],
      "onnx/decoder_model_merged_quantized.onnx": [
        60212804,
        "xrfwT/G6D70b9oUlmbTAytb+US1XzYh/RO82z3BUJMs=",
      ],
      "onnx/encoder_model_quantized.onnx": [
        52899742,
        "hNXhcbYmvItrIg0CKsWGlulSjCXe6symK1y/Q2RUepk=",
      ],
      "tokenizer.json": [
        6381339,
        "swbQMBzygL/WR9cGe1reKpe5h+bWeN8RBwPAAkM2Q/8=",
      ],
      "tokenizer_config.json": [
        282,
        "CISazApTnEdJ2GZenWIXc1UDqXhxzOvuqKdi1fuhrPc=",
      ],
    },
  },
};
for (const [model, { revision, assets }] of Object.entries(models)) {
  for (const [path, record] of Object.entries(assets)) {
    files[model + "/" + path] = [
      `https://huggingface.co/Xenova/${model}/resolve/${revision}/${path}`,
      ...record,
    ];
  }
}
export { files };
export const version =
  "layout-1/tess6-int/transformers3.8.1-q8/" +
  Object.values(models)
    .map((m) => m.revision.slice(0, 12))
    .join("/");
export const ocrLanguages = {
  en: ["eng"],
  ja: ["jpn", "jpn_vert"],
  ko: ["kor"],
  "zh-Hans": ["chi_sim", "chi_sim_vert"],
  "zh-Hant": ["chi_tra", "chi_tra_vert"],
  auto: Object.keys(languages),
};
export function route(source, target) {
  const steps = [];
  if (source !== "en") steps.push("opus-mt-" + source.slice(0, 2) + "-en");
  if (target !== "en") steps.push("opus-mt-en-ROMANCE");
  return steps;
}
export function resources(steps) {
  return steps.length
    ? [
        "transformers",
        "wasm",
        ...steps.flatMap((model) =>
          Object.keys(models[model].assets).map((path) => model + "/" + path),
        ),
      ]
    : [];
}
