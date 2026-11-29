/* =========================
   BULK PRODUCT IMPORT
   CSV / JSON parsing + automatic image matching.
========================= */

const ALIASES = {
    id: [
        "id",
        "sku",
        "code",
        "productid",
        "productcode",
        "itemcode",
        "productsku"
    ],
    name: [
        "name",
        "title",
        "product",
        "productname",
        "itemname"
    ],
    description: [
        "description",
        "desc",
        "details",
        "about"
    ],
    category: [
        "category",
        "type",
        "collection",
        "material"
    ],
    price: [
        "price",
        "rate",
        "pricepersqft",
        "pricepersquarefoot",
        "mrp",
        "amount"
    ],
    finish: [
        "finish",
        "surface",
        "texture"
    ],
    size: [
        "size",
        "dimensions",
        "dimension"
    ],
    quantity: [
        "quantity",
        "qty",
        "stock",
        "stockquantity",
        "pieces"
    ],
    boxes: [
        "boxes",
        "box",
        "boxcount"
    ],
    image: [
        "image",
        "imageurl",
        "mainimage",
        "photo",
        "photourl",
        "thumbnail"
    ],
    images: [
        "images",
        "imageurls",
        "photos",
        "gallery",
        "additionalimages"
    ],
    imageFile: [
        "imagefile",
        "imagefilename",
        "filename",
        "photofilename",
        "imagefiles",
        "imagefilenames"
    ]
};

export const BULK_TEMPLATE_CSV = [
    "id,name,description,category,price,finish,size,quantity,boxes,image,images,image_file",
    "k6201,K 6201,Vitrified polished floor tiles,VITRIFIED,2500,Polished,600 x 600 mm,288,200,https://example.com/k6201.jpg,https://example.com/k6201-2.jpg,k6201-1.jpg",
    "k6204,K 6204,Vitrified polished floor tiles,VITRIFIED,2400,Matt,600 x 600 mm,288,200,,https://example.com/k6204-1.jpg|https://example.com/k6204-2.jpg,k6204-1.jpg",
    "statuario,Statuario Marble,Premium Italian marble,MARBLE,,Polished,1200 x 600 mm,,,,"
].join("\n");

function normalizeHeader(value) {
    return String(value == null ? "" : value)
        .replace(/^\uFEFF/, "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");
}

function normalizeRowKeys(row) {
    const out = {};

    Object.keys(row || {}).forEach(function (key) {
        const normalized = normalizeHeader(key);

        if (normalized && out[normalized] == null) {
            out[normalized] = row[key];
        }
    });

    return out;
}

function pick(row, aliases) {
    for (let i = 0; i < aliases.length; i++) {
        const value = row[aliases[i]];

        if (value != null && String(value).trim() !== "") {
            return String(value).trim();
        }
    }

    return "";
}

function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const character = text[i];

        if (inQuotes) {
            if (character === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += character;
            }

            continue;
        }

        if (character === '"') {
            inQuotes = true;
        } else if (character === ",") {
            row.push(field);
            field = "";
        } else if (character === "\n") {
            row.push(field);
            rows.push(row);
            row = [];
            field = "";
        } else if (character !== "\r") {
            field += character;
        }
    }

    if (field.length || row.length) {
        row.push(field);
        rows.push(row);
    }

    return rows.filter(function (cells) {
        return cells.some(function (cell) {
            return String(cell).trim() !== "";
        });
    });
}

function parseCsv(text) {
    const table = parseCsvRows(text);

    if (!table.length) return [];

    const headers = table[0].map(normalizeHeader);

    return table.slice(1).map(function (cells) {
        const row = {};

        headers.forEach(function (header, index) {
            if (header) {
                row[header] = cells[index] == null ? "" : cells[index];
            }
        });

        return row;
    });
}

export function parseProductData(text, fileName) {
    const trimmed = String(text == null ? "" : text)
        .replace(/^\uFEFF/, "")
        .trim();

    if (!trimmed) return [];

    const lowerName = String(fileName || "").toLowerCase();
    const looksLikeJson =
        lowerName.endsWith(".json") ||
        trimmed.startsWith("[") ||
        trimmed.startsWith("{");

    if (looksLikeJson) {
        try {
            const data = JSON.parse(trimmed);
            const list = Array.isArray(data)
                ? data
                : Array.isArray(data.products)
                    ? data.products
                    : [data];

            return list
                .filter(function (item) {
                    return item && typeof item === "object";
                })
                .map(normalizeRowKeys);
        } catch (error) {
            // Fall back to CSV parsing below.
        }
    }

    return parseCsv(trimmed).map(normalizeRowKeys);
}

function splitList(value) {
    return String(value == null ? "" : value)
        .split(/[|;\n]+/)
        .map(function (item) {
            return item.trim();
        })
        .filter(Boolean);
}

function pickList(row, aliases) {
    for (let i = 0; i < aliases.length; i++) {
        const value = row[aliases[i]];

        if (value == null || value === "") continue;

        if (Array.isArray(value)) {
            return value
                .map(function (item) {
                    return String(item == null ? "" : item).trim();
                })
                .filter(Boolean);
        }

        const text = String(value).trim();

        if (text) {
            return splitList(text);
        }
    }

    return [];
}

function isUrl(value) {
    return /^(https?:\/\/|data:|\/|\.\/|\.\.\/)/i.test(String(value || ""));
}

function dedupe(values) {
    const seen = new Set();
    const out = [];

    values.forEach(function (value) {
        const key = String(value);

        if (!seen.has(key)) {
            seen.add(key);
            out.push(value);
        }
    });

    return out;
}

function parseNumber(value) {
    const cleaned = String(value == null ? "" : value).replace(/[₹,\s]/g, "");

    if (!cleaned) return null;

    const number = Number(cleaned);

    return Number.isFinite(number) ? number : null;
}

function parsePositiveNumber(value) {
    const number = parseNumber(value);

    return number != null && number > 0 ? number : null;
}

function parseInteger(value) {
    const number = parseNumber(value);

    return number != null && Number.isFinite(number)
        ? Math.round(number)
        : null;
}

function normalizeCategory(value) {
    const raw = String(value == null ? "" : value).trim().toUpperCase();

    if (!raw) return "MARBLE";

    if (raw.indexOf("MARBLE") !== -1) return "MARBLE";
    if (raw.indexOf("PORCELAIN") !== -1) return "PORCELAIN";
    if (raw.indexOf("VITRIFIED") !== -1) return "VITRIFIED";
    if (raw.indexOf("GRANITE") !== -1) return "GRANITE";
    if (raw.indexOf("CERAMIC") !== -1 || raw.indexOf("TILE") !== -1) {
        return "CERAMIC";
    }

    return raw;
}

function makeId(name, usedIds) {
    const base =
        String(name)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "")
            .slice(0, 40) || "product";

    return uniqueId(base, usedIds);
}

function sanitizeId(value) {
    return String(value == null ? "" : value)
        .trim()
        .replace(/[.#$\[\]\/]/g, "-")
        .replace(/\s+/g, " ")
        .replace(/^-+|-+$/g, "");
}

function uniqueId(base, usedIds) {
    let id = base;
    let counter = 2;

    while (usedIds.has(id)) {
        id = base + "-" + counter;
        counter++;
    }

    usedIds.add(id);

    return id;
}

export function normalizeKey(value) {
    return String(value == null ? "" : value)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");
}

function stripExtension(fileName) {
    return String(fileName == null ? "" : fileName).replace(/\.[^.]+$/, "");
}

function imageKeys(fileName) {
    const base = stripExtension(fileName).trim();
    const fullKey = normalizeKey(base);

    const match = base.match(
        /^(.*?)(?:[\s_-]*\((\d{1,2})\)|[\s_-]+(\d{1,2}))$/
    );

    if (match) {
        const baseKey = normalizeKey(match[1]);
        const order = Number(match[2] || match[3]);

        if (baseKey && baseKey !== fullKey) {
            return { fullKey: fullKey, baseKey: baseKey, order: order };
        }
    }

    return { fullKey: fullKey, baseKey: fullKey, order: 0 };
}

function normalizeProductRow(row, index, usedIds) {
    const name = pick(row, ALIASES.name);

    if (!name) return null;

    const explicitId = sanitizeId(pick(row, ALIASES.id));
    const id = explicitId ? uniqueId(explicitId, usedIds) : makeId(name, usedIds);

    const imageValues = [].concat(
        pickList(row, ALIASES.image),
        pickList(row, ALIASES.images)
    );

    const imageUrls = [];
    const imageFileRefs = pickList(row, ALIASES.imageFile);

    imageValues.forEach(function (value) {
        if (isUrl(value)) {
            imageUrls.push(value);
        } else {
            imageFileRefs.push(value);
        }
    });

    return {
        id: id,
        name: name,
        description: pick(row, ALIASES.description),
        category: normalizeCategory(pick(row, ALIASES.category)),
        price: parsePositiveNumber(pick(row, ALIASES.price)),
        finish: pick(row, ALIASES.finish),
        size: pick(row, ALIASES.size),
        quantity: parseInteger(pick(row, ALIASES.quantity)),
        boxes: parseInteger(pick(row, ALIASES.boxes)),
        images: dedupe(imageUrls),
        imageFileRefs: dedupe(imageFileRefs),
        _files: [],
        _row: index + 2
    };
}

export function matchImagesToProducts(products, files) {
    const fileList = Array.from(files || []);
    const used = new Set();
    const fileByKey = new Map();

    fileList.forEach(function (file) {
        const key = normalizeKey(stripExtension(file.name));

        if (key && !fileByKey.has(key)) {
            fileByKey.set(key, file);
        }
    });

    products.forEach(function (product) {
        product._files = [];

        (product.imageFileRefs || []).forEach(function (ref) {
            const key = normalizeKey(stripExtension(ref));
            const file = fileByKey.get(key);

            if (file && !used.has(file.name)) {
                product._files.push({
                    file: file,
                    order: 0,
                    name: file.name
                });
                used.add(file.name);
            }
        });
    });

    const productByKey = new Map();

    products.forEach(function (product) {
        const keys = [product.id, product.name].concat(
            product.imageFileRefs || []
        );

        keys.forEach(function (value) {
            const key = normalizeKey(stripExtension(value));

            if (key && !productByKey.has(key)) {
                productByKey.set(key, product);
            }
        });
    });

    const unmatchedFiles = [];

    fileList.forEach(function (file) {
        if (used.has(file.name)) return;

        const keys = imageKeys(file.name);
        const product =
            productByKey.get(keys.fullKey) ||
            productByKey.get(keys.baseKey);

        if (!product) {
            unmatchedFiles.push(file);
            return;
        }

        product._files.push({
            file: file,
            order: keys.order,
            name: file.name
        });
        used.add(file.name);
    });

    products.forEach(function (product) {
        product._files.sort(function (a, b) {
            return a.order - b.order || a.name.localeCompare(b.name);
        });

        product._files = product._files.map(function (entry) {
            return entry.file;
        });
    });

    return { unmatchedFiles: unmatchedFiles };
}

export function prepareBulkImport(text, fileName, imageFiles) {
    const rows = parseProductData(text, fileName);
    const usedIds = new Set();
    const products = [];
    let skippedRows = 0;

    rows.forEach(function (row, index) {
        const product = normalizeProductRow(row, index, usedIds);

        if (!product) {
            skippedRows++;
            return;
        }

        products.push(product);
    });

    const matched = matchImagesToProducts(products, imageFiles);

    return {
        products: products,
        unmatchedFiles: matched.unmatchedFiles,
        skippedRows: skippedRows,
        totalRows: rows.length
    };
}
