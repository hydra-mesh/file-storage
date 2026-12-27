// src/library/contract.ts
/** Measured compromise for new whole files. See results/THRESHOLD.md. */
var DEFAULT_THRESHOLD = 262144;
/** Stable error code. Browser-specific detail remains available as cause. */
var StorageError = class extends Error {
	code;
	constructor(code, message, cause) {
		super(message, { cause });
		this.code = code;
		this.name = "StorageError";
	}
};
function check(value, label) {
	if (!value) throw new StorageError("INVALID", "Invalid " + label);
}
function keyOf(key) {
	check(typeof key === "string" && key.length > 0 && key.length <= 1024 && !/[\u0000\uD800-\uDFFF]/u.test(key), "key or identifier");
	return key;
}
function active(signal) {
	check(signal === void 0 || signal instanceof AbortSignal, "signal");
	if (signal?.aborted) throw new StorageError("ABORTED", "Operation cancelled", signal.reason);
}
function failure(e, signal) {
	if (e instanceof StorageError) return e;
	if (signal?.aborted) return new StorageError("ABORTED", "Operation cancelled", e);
	return new StorageError(e instanceof DOMException && e.name === "QuotaExceededError" ? "QUOTA" : "IO", "Storage operation failed", e);
}
function isBytes(n) {
	return Number.isSafeInteger(n) && n >= 0;
}
function choose(size, random, threshold) {
	return size !== void 0 && size <= threshold && !random ? "indexeddb" : "opfs";
}
// node_modules/idb/build/index.js
var instanceOfAny = (object, constructors) => constructors.some((c) => object instanceof c);
var idbProxyableTypes;
var cursorAdvanceMethods;
function getIdbProxyableTypes() {
	return idbProxyableTypes || (idbProxyableTypes = [
		IDBIndex,
		IDBObjectStore,
		IDBCursor,
		IDBDatabase,
		IDBTransaction
	]);
}
function getCursorAdvanceMethods() {
	return cursorAdvanceMethods || (cursorAdvanceMethods = [
		"advance",
		"continue",
		"continuePrimaryKey"
	].map((method) => IDBCursor.prototype[method]));
}
var transactionDoneMap = /* @__PURE__ */ new WeakMap();
var transformCache = /* @__PURE__ */ new WeakMap();
var reverseTransformCache = /* @__PURE__ */ new WeakMap();
function promisifyRequest(request) {
	const promise = new Promise((resolve, reject) => {
		const unlisten = () => {
			request.removeEventListener("success", success);
			request.removeEventListener("error", error);
		};
		const success = () => {
			resolve(wrap(request.result));
			unlisten();
		};
		const error = () => {
			reject(request.error);
			unlisten();
		};
		request.addEventListener("success", success);
		request.addEventListener("error", error);
	});
	reverseTransformCache.set(promise, request);
	return promise;
}
function cacheDonePromiseForTransaction(tx) {
	if (transactionDoneMap.has(tx)) return;
	const done = new Promise((resolve, reject) => {
		const unlisten = () => {
			tx.removeEventListener("complete", complete);
			tx.removeEventListener("error", error);
			tx.removeEventListener("abort", error);
		};
		const complete = () => {
			resolve();
			unlisten();
		};
		const error = () => {
			reject(tx.error || new DOMException("AbortError", "AbortError"));
			unlisten();
		};
		tx.addEventListener("complete", complete);
		tx.addEventListener("error", error);
		tx.addEventListener("abort", error);
	});
	transactionDoneMap.set(tx, done);
}
var idbProxyTraps = {
	get(target, prop, receiver) {
		if (target instanceof IDBTransaction) {
			if (prop === "done") return transactionDoneMap.get(target);
			if (prop === "store") return receiver.objectStoreNames[1] ? void 0 : receiver.objectStore(receiver.objectStoreNames[0]);
		}
		return wrap(target[prop]);
	},
	set(target, prop, value) {
		target[prop] = value;
		return true;
	},
	has(target, prop) {
		if (target instanceof IDBTransaction && (prop === "done" || prop === "store")) return true;
		return prop in target;
	}
};
function replaceTraps(callback) {
	idbProxyTraps = callback(idbProxyTraps);
}
function wrapFunction(func) {
	if (getCursorAdvanceMethods().includes(func)) return function(...args) {
		func.apply(unwrap(this), args);
		return wrap(this.request);
	};
	return function(...args) {
		return wrap(func.apply(unwrap(this), args));
	};
}
function transformCachableValue(value) {
	if (typeof value === "function") return wrapFunction(value);
	if (value instanceof IDBTransaction) cacheDonePromiseForTransaction(value);
	if (instanceOfAny(value, getIdbProxyableTypes())) return new Proxy(value, idbProxyTraps);
	return value;
}
function wrap(value) {
	if (value instanceof IDBRequest) return promisifyRequest(value);
	if (transformCache.has(value)) return transformCache.get(value);
	const newValue = transformCachableValue(value);
	if (!Object.is(newValue, value)) {
		transformCache.set(value, newValue);
		reverseTransformCache.set(newValue, value);
	}
	return newValue;
}
var unwrap = (value) => reverseTransformCache.get(value);
/**
* Open a database.
*
* @param name Name of the database.
* @param version Schema version.
* @param callbacks Additional callbacks.
*/
function openDB(name, version, { blocked, upgrade, blocking, terminated } = {}) {
	const request = indexedDB.open(name, version);
	const openPromise = wrap(request);
	if (upgrade) request.addEventListener("upgradeneeded", (event) => {
		upgrade(wrap(request.result), event.oldVersion, event.newVersion, wrap(request.transaction), event);
	});
	if (blocked) request.addEventListener("blocked", (event) => blocked(event.oldVersion, event.newVersion, event));
	openPromise.then((db) => {
		if (terminated) db.addEventListener("close", () => terminated());
		if (blocking) db.addEventListener("versionchange", (event) => blocking(event.oldVersion, event.newVersion, event));
	}).catch(() => {});
	return openPromise;
}
var readMethods = [
	"get",
	"getKey",
	"getAll",
	"getAllKeys",
	"count"
];
var writeMethods = [
	"put",
	"add",
	"delete",
	"clear"
];
var cachedMethods = {};
function getMethod(target, prop) {
	if (!(target instanceof IDBDatabase && !(prop in target) && typeof prop === "string")) return;
	if (cachedMethods[prop]) return cachedMethods[prop];
	const targetFuncName = prop.replace(/FromIndex$/, "");
	const useIndex = prop !== targetFuncName;
	const isWrite = writeMethods.includes(targetFuncName);
	if (!(targetFuncName in (useIndex ? IDBIndex : IDBObjectStore).prototype) || !(isWrite || readMethods.includes(targetFuncName))) return;
	const method = async function(storeName, ...args) {
		const tx = this.transaction(storeName, isWrite ? "readwrite" : "readonly");
		let target = tx.store;
		if (useIndex) target = target.index(args.shift());
		return (await Promise.all([target[targetFuncName](...args), isWrite && tx.done]))[0];
	};
	return cachedMethods[prop] = method;
}
replaceTraps((oldTraps) => ({
	...oldTraps,
	get: (target, prop, receiver) => getMethod(target, prop) || oldTraps.get(target, prop, receiver),
	has: (target, prop) => !!getMethod(target, prop) || oldTraps.has(target, prop)
}));
var advanceMethodProps = [
	"advance",
	"continue",
	"continuePrimaryKey"
];
var methodMap = {};
var advanceResults = /* @__PURE__ */ new WeakMap();
var ittrProxiedCursorToOriginalProxy = /* @__PURE__ */ new WeakMap();
var cursorIteratorTraps = { get(target, prop) {
	if (!advanceMethodProps.includes(prop)) return target[prop];
	let cachedFunc = methodMap[prop];
	if (!cachedFunc) cachedFunc = methodMap[prop] = function(...args) {
		advanceResults.set(this, ittrProxiedCursorToOriginalProxy.get(this)[prop](...args));
	};
	return cachedFunc;
} };
async function* iterate(...args) {
	let cursor = this;
	if (!(cursor instanceof IDBCursor)) cursor = await cursor.openCursor(...args);
	if (!cursor) return;
	cursor = cursor;
	const proxiedCursor = new Proxy(cursor, cursorIteratorTraps);
	ittrProxiedCursorToOriginalProxy.set(proxiedCursor, cursor);
	reverseTransformCache.set(proxiedCursor, unwrap(cursor));
	while (cursor) {
		yield proxiedCursor;
		cursor = await (advanceResults.get(proxiedCursor) || cursor.continue());
		advanceResults.delete(proxiedCursor);
	}
}
function isIteratorProp(target, prop) {
	return prop === Symbol.asyncIterator && instanceOfAny(target, [
		IDBIndex,
		IDBObjectStore,
		IDBCursor
	]) || prop === "iterate" && instanceOfAny(target, [IDBIndex, IDBObjectStore]);
}
replaceTraps((oldTraps) => ({
	...oldTraps,
	get(target, prop, receiver) {
		if (isIteratorProp(target, prop)) return iterate;
		return oldTraps.get(target, prop, receiver);
	},
	has(target, prop) {
		return isIteratorProp(target, prop) || oldTraps.has(target, prop);
	}
}));
// src/library/io.ts
/** Only generated names are ever passed to OPFS. Test actual writes, including re-opening. */
async function directory(name, signal) {
	const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
	await navigator.locks.request(name + ":probe", { signal }, async () => {
		try {
			const file = await stage(await dir.getDirectoryHandle("probe", { create: true }), "test", new Uint8Array([37]), 1, signal);
			if (new Uint8Array(await file.arrayBuffer())[0] !== 37) throw new StorageError("UNSUPPORTED", "OPFS probe failed");
		} catch (e) {
			if (!(e instanceof DOMException && e.name === "QuotaExceededError")) throw e;
		} finally {
			await dir.removeEntry("probe", { recursive: true }).catch(() => {});
		}
	});
	return dir;
}
/** One pending write at a time. A stalled producer must not prevent cancellation. */
async function pump(stream, out, expected, signal) {
	const reader = stream.getReader();
	const cancel = () => {
		reader.cancel().catch(() => {});
	};
	signal?.addEventListener("abort", cancel, { once: true });
	let size = 0;
	try {
		for (;;) {
			active(signal);
			const { value, done } = await reader.read();
			active(signal);
			if (done) break;
			check(value instanceof Uint8Array && value.buffer instanceof ArrayBuffer, "byte chunk");
			size += value.byteLength;
			check(Number.isSafeInteger(size) && (expected === void 0 || size <= expected), "stream length");
			if (value.byteLength) await out.write(value.byteLength === value.buffer.byteLength ? value : new Uint8Array(value));
		}
		check(expected === void 0 || size === expected, "stream length");
		return size;
	} catch (e) {
		cancel();
		throw e;
	} finally {
		signal?.removeEventListener("abort", cancel);
		reader.releaseLock();
	}
}
/** Write a fresh, unpublished version and verify its physical length. */
async function stage(dir, id, source, expected, signal) {
	const handle = await dir.getFileHandle(id, { create: true });
	if (typeof handle.createWritable !== "function") throw new StorageError("UNSUPPORTED", "OPFS file writing unavailable");
	const out = await handle.createWritable();
	let size;
	try {
		active(signal);
		if (source instanceof ReadableStream) size = await pump(source, out, expected, signal);
		else {
			size = source instanceof Blob ? source.size : source.byteLength;
			if (size) await out.write(source);
		}
		active(signal);
		await out.close();
	} catch (e) {
		await out.abort().catch(() => {});
		throw e;
	}
	const file = await handle.getFile();
	if (file.size !== size) throw new StorageError("CORRUPT", "Staged file length differs");
	return file;
}
// src/library/integrity.ts
var windowBytes = 4194304;
/** OPFS folder names are generated UUIDs. Never coerce an IndexedDB key to a path. */
function versionId(id) {
	return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
}
function validKey(value) {
	try {
		keyOf(value);
		return true;
	} catch {
		return false;
	}
}
function corrupt(message) {
	throw new StorageError("CORRUPT", message);
}
function owner({ key, version, size, backend, type }) {
	return JSON.stringify([
		key,
		version,
		size,
		backend,
		type
	]);
}
function checked(key, row) {
	if (!row || !validKey(key) || row.key !== key || !versionId(row.version) || !isBytes(row.size) || !["opfs", "indexeddb"].includes(row.backend) || typeof row.type !== "string") corrupt("Invalid file record");
	const meta = row.integrity;
	if ("integrity" in row && (!meta || meta.owner !== owner(row) || typeof meta.hash !== "string" || !/^[a-f0-9]{64}$/.test(meta.hash) || row.backend === "opfs" && !Number.isFinite(meta.modified))) corrupt("Invalid version metadata");
	const { version, size, backend, type } = row;
	return {
		key,
		version,
		size,
		backend,
		type
	};
}
/** Digest fixed-size windows, then the list of digests. Not a standard file SHA-256. */
async function fingerprint(blob, signal) {
	const hashes = new Uint8Array(32 * Math.ceil(blob.size / windowBytes));
	for (let offset = 0; offset < blob.size; offset += windowBytes) {
		active(signal);
		const end = Math.min(blob.size, offset + windowBytes);
		const bytes = await blob.slice(offset, end).arrayBuffer();
		if (bytes.byteLength !== end - offset) corrupt("Incomplete verification read");
		hashes.set(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), offset / windowBytes * 32);
	}
	active(signal);
	const hash = await crypto.subtle.digest("SHA-256", hashes);
	return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}
async function seal(entry, data, signal) {
	if (data.size !== entry.size) corrupt("Incomplete file");
	return {
		...entry,
		integrity: {
			owner: owner(entry),
			hash: await fingerprint(data, signal),
			modified: data instanceof File ? data.lastModified : void 0
		}
	};
}
async function inspect(row, data, full, signal) {
	if (data.size !== row.size) corrupt("Wrong file length");
	const meta = row.integrity;
	if (!meta) {
		if (full) throw new StorageError("UNSUPPORTED", "Legacy version has no checksum");
		return;
	}
	if (full || row.backend === "indexeddb" || data.size <= 4194304 || data instanceof File && data.lastModified !== meta.modified) {
		if (await fingerprint(data, signal) !== meta.hash) corrupt("Content changed");
	}
}
// src/library/local.ts
var strict = { durability: "strict" };
function match(old, expected) {
	if (expected !== void 0 && (old?.version ?? null) !== expected) throw new StorageError("CONFLICT", "Version changed");
}
async function connect(name, threshold, signal) {
	if (typeof globalThis.navigator?.storage?.getDirectory !== "function" || typeof navigator.locks?.request !== "function" || typeof globalThis.indexedDB?.open !== "function" || typeof globalThis.crypto?.subtle?.digest !== "function" || typeof globalThis.ReadableStream !== "function" || typeof globalThis.Blob !== "function" || typeof globalThis.File !== "function" || typeof globalThis.AbortSignal !== "function" || typeof globalThis.crypto?.randomUUID !== "function") throw new StorageError("UNSUPPORTED", "Secure OPFS, Web Locks and IndexedDB required");
	const dir = await directory(name, signal);
	active(signal);
	const db = await openDB(name, 1, {
		upgrade(db) {
			db.createObjectStore("entries");
			db.createObjectStore("bytes");
			db.createObjectStore("pending");
		},
		blocking() {
			db.close();
		}
	});
	const local = new Local(db, dir, name, threshold);
	try {
		await local.recover();
		return local;
	} catch (e) {
		db.close();
		throw e;
	}
}
/** Writers stage concurrently on different keys. Readers block only publication. */
var Local = class {
	db;
	dir;
	name;
	threshold;
	constructor(db, dir, name, threshold) {
		this.db = db;
		this.dir = dir;
		this.name = name;
		this.threshold = threshold;
	}
	close() {
		this.db.close();
	}
	async list() {
		const tx = this.db.transaction("entries");
		const [keys, rows] = await Promise.all([
			tx.store.getAllKeys(),
			tx.store.getAll(),
			tx.done
		]);
		const seen = /* @__PURE__ */ new Set();
		return rows.map((row, i) => {
			const item = checked(keys[i], row);
			if (seen.has(item.version)) corrupt("Duplicate version");
			seen.add(item.version);
			return item;
		});
	}
	async lookup(key) {
		const row = await this.db.get("entries", key);
		if (row === void 0) return;
		checked(key, row);
		if (!row.integrity && (await this.db.getAll("entries")).some((r) => r?.version === row.version && r.key !== key)) corrupt("Ambiguous legacy version");
		return row;
	}
	async lock(key, slot) {
		const prefix = this.name + ":" + slot;
		const full = prefix + ":" + keyOf(key);
		if (full.length <= 1024) return full;
		try {
			await navigator.locks.request(full, { ifAvailable: true }, () => {});
			return full;
		} catch (error) {
			if (!(error instanceof DOMException && error.name === "NotSupportedError")) throw error;
		}
		const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
		return prefix + "#" + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
	}
	async clean(id) {
		if (!versionId(id)) throw new StorageError("CORRUPT", "Bad journal entry");
		try {
			await this.dir.removeEntry(id, { recursive: true });
		} catch (e) {
			if (!(e instanceof DOMException && e.name === "NotFoundError")) throw e;
		}
		await this.db.delete("pending", id);
	}
	async recover() {
		for (const id of await this.db.getAllKeys("pending")) {
			const key = await this.db.get("pending", id);
			if (!versionId(id) || !key || !validKey(key)) continue;
			await navigator.locks.request(await this.lock(key, "write"), { ifAvailable: true }, async (lock) => {
				if (lock && await this.db.get("pending", id) === key && !(await this.db.getAll("entries")).some((row) => row?.version === id)) await this.clean(id).catch(() => {});
			});
		}
	}
	async read(key, version, use, signal, full = false) {
		return navigator.locks.request(await this.lock(key, "publish"), {
			mode: "shared",
			signal
		}, async () => {
			active(signal);
			const entry = await this.lookup(key);
			if (!entry) throw new StorageError("NOT_FOUND", "Unknown file");
			match(entry, version);
			let blob;
			if (entry.backend === "indexeddb") {
				const data = await this.db.get("bytes", key);
				if (!(data instanceof Uint8Array)) throw new StorageError("CORRUPT", "Missing bytes");
				blob = new Blob([data], { type: entry.type });
			} else try {
				blob = await (await (await this.dir.getDirectoryHandle(entry.version)).getFileHandle("data")).getFile();
			} catch (e) {
				if (e instanceof DOMException && ["NotFoundError", "TypeMismatchError"].includes(e.name)) throw new StorageError("CORRUPT", "Missing version", e);
				throw e;
			}
			await inspect(entry, blob, full, signal);
			active(signal);
			return use(blob.type === entry.type ? blob : blob.slice(0, blob.size, entry.type));
		});
	}
	/** A strict transaction transfers ownership from the journal to the live catalog. */
	async publish(key, old, next, bytes) {
		const tx = this.db.transaction([
			"entries",
			"bytes",
			"pending"
		], "readwrite", strict);
		const jobs = [tx.done];
		try {
			jobs.push(next ? tx.objectStore("entries").put(next, key) : tx.objectStore("entries").delete(key));
			if (bytes) jobs.push(tx.objectStore("bytes").put(bytes, key));
			else if (old?.backend === "indexeddb") jobs.push(tx.objectStore("bytes").delete(key));
			if (next?.backend === "opfs") jobs.push(tx.objectStore("pending").delete(next.version));
			if (old?.backend === "opfs") jobs.push(tx.objectStore("pending").put(key, old.version));
			await Promise.all(jobs);
		} catch (e) {
			try {
				tx.abort();
			} catch {}
			await Promise.allSettled(jobs);
			throw e;
		}
	}
	async commit(key, signal, old, next, bytes) {
		await navigator.locks.request(await this.lock(key, "publish"), { signal }, () => {
			active(signal);
			return this.publish(key, old, next, bytes);
		});
		if (old?.backend === "opfs") await this.clean(old.version).catch(() => {});
	}
	async remove(key, { expectedVersion, signal }) {
		return navigator.locks.request(await this.lock(key, "write"), { signal }, async () => {
			const old = await this.lookup(key);
			match(old, expectedVersion);
			if (!old) return false;
			await this.commit(key, signal, old);
			return true;
		});
	}
	async save(key, input, options) {
		const { signal, expectedVersion, size, requiresRandomAccess = false } = options;
		check(typeof requiresRandomAccess === "boolean", "requiresRandomAccess");
		check(size === void 0 || isBytes(size), "size");
		check(input instanceof Blob || input instanceof ReadableStream && !input.locked || input instanceof Uint8Array && input.buffer instanceof ArrayBuffer, "source");
		const source = input instanceof Uint8Array ? new Uint8Array(input) : input;
		const known = source instanceof Blob ? source.size : source instanceof Uint8Array ? source.length : void 0;
		check(size === void 0 || known === void 0 || size === known, "source length");
		const backend = choose(known, requiresRandomAccess, this.threshold);
		return navigator.locks.request(await this.lock(key, "write"), { signal }, async () => {
			const old = await this.lookup(key);
			match(old, expectedVersion);
			active(signal);
			const version = crypto.randomUUID();
			if (!versionId(version) || old?.version === version) throw new StorageError("IO", "Invalid or reused version identifier");
			let reserved = false;
			let bytes;
			let staged;
			try {
				if (backend === "opfs") {
					try {
						await this.dir.getDirectoryHandle(version);
						throw new StorageError("IO", "Version directory already exists");
					} catch (error) {
						if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
					}
					const tx = this.db.transaction("pending", "readwrite", strict);
					await Promise.all([tx.done, tx.store.add(key, version)]);
					reserved = true;
					staged = await stage(await this.dir.getDirectoryHandle(version, { create: true }), "data", source, size, signal);
				} else {
					if (source instanceof ReadableStream) throw new StorageError("INVALID", "Unexpected stream");
					bytes = source instanceof Blob ? new Uint8Array(await source.arrayBuffer()) : source;
					staged = new Blob([bytes]);
					if (bytes.length !== known) throw new StorageError("CORRUPT", "Incomplete input");
				}
				const next = {
					key,
					version,
					size: staged.size,
					backend,
					type: source instanceof Blob ? source.type : ""
				};
				await this.commit(key, signal, old, await seal(next, staged, signal), bytes);
				return next;
			} catch (e) {
				if (reserved && await this.db.get("pending", version).catch(() => void 0) === key) await this.clean(version).catch(() => {});
				throw e;
			}
		});
	}
};
// src/library/providers.ts
function validate(asset) {
	check(asset && typeof asset === "object", "asset");
	keyOf(asset.id);
	keyOf(asset.version);
	check(Array.isArray(asset.parts) && asset.parts.length, "parts");
	const keys = /* @__PURE__ */ new Set();
	for (const part of asset.parts) {
		check(part && !keys.has(keyOf(part.key)) && isBytes(part.bytes), "part");
		keys.add(part.key);
		if (part.digest !== void 0) keyOf(part.digest);
	}
}
async function interruptible(signal, work) {
	active(signal);
	if (!signal) return work();
	let onAbort;
	const cancelled = new Promise((_, reject) => {
		onAbort = () => reject(new StorageError("ABORTED", "Provider read cancelled", signal.reason));
		signal.addEventListener("abort", onAbort, { once: true });
	});
	try {
		return await Promise.race([cancelled, work()]);
	} finally {
		signal.removeEventListener("abort", onAbort);
	}
}
var Registry = class {
	sources = /* @__PURE__ */ new Map();
	index = /* @__PURE__ */ new Map();
	offline = /* @__PURE__ */ new Set();
	constructor(providers) {
		check(Array.isArray(providers), "providers");
		for (const p of providers) {
			check(p && typeof p.list === "function" && typeof p.open === "function" && !this.sources.has(keyOf(p.id)), "provider");
			this.sources.set(p.id, p);
		}
	}
	list() {
		return Array.from(this.index.values()).flat().map((x) => ({ ...x }));
	}
	issues() {
		return [...this.offline];
	}
	source(id) {
		const p = this.sources.get(keyOf(id));
		if (!p) throw new StorageError("NOT_FOUND", "Unknown provider");
		return p;
	}
	refresh(signal) {
		return interruptible(signal, () => this.inventory(signal));
	}
	async inventory(signal) {
		for (const [id, p] of this.sources) {
			const entries = [];
			const seen = /* @__PURE__ */ new Set();
			try {
				active(signal);
				for await (const asset of p.list(signal)) {
					active(signal);
					validate(asset);
					const ref = JSON.stringify([asset.id, asset.version]);
					check(!seen.has(ref), "duplicate asset");
					seen.add(ref);
					for (const part of asset.parts) entries.push({
						backend: "provider",
						provider: id,
						key: asset.id,
						version: asset.version,
						part: part.key,
						size: part.bytes,
						digest: part.digest
					});
				}
				active(signal);
				this.index.set(id, entries);
				this.offline.delete(id);
			} catch {
				active(signal);
				this.offline.add(id);
			}
		}
		return this.issues();
	}
	async open(entry, signal) {
		const { key, version, part, provider } = entry;
		const p = this.source(provider);
		const ref = this.index.get(provider)?.find((x) => x.key === key && x.version === version && x.part === part);
		if (!ref) throw new StorageError("NOT_FOUND", "Unknown provider part");
		try {
			const data = await interruptible(signal, () => p.open(key, version, part, signal));
			active(signal);
			if (!(data instanceof Blob) || data.size !== ref.size) throw new StorageError("CORRUPT", "Provider length mismatch");
			return data;
		} catch (e) {
			active(signal);
			if (e instanceof StorageError) throw e;
			throw new StorageError("PROVIDER", "Cannot open provider part", e);
		}
	}
	async change(task, signal) {
		try {
			await task();
		} catch (e) {
			active(signal);
			if (e instanceof StorageError) throw e;
			throw new StorageError("PROVIDER", "Provider update failed", e);
		}
	}
	async transfer(id, asset, open, signal) {
		const p = this.source(id);
		if (!p.import) throw new StorageError("UNSUPPORTED", "Provider has no import");
		validate(asset);
		check(typeof open === "function", "open");
		await this.change(() => p.import(asset, open, signal), signal);
	}
	async remove(id, key, version, signal) {
		const p = this.source(id);
		if (!p.remove) throw new StorageError("UNSUPPORTED", "Provider has no remove");
		await this.change(() => p.remove(keyOf(key), keyOf(version), signal), signal);
	}
};
// src/library/index.ts
/** Open an isolated namespace in a secure context. The caller owns close(). */
async function createFileStorage(options = {}) {
	check(options && typeof options === "object" && !Array.isArray(options), "options");
	const { namespace = "default", thresholdBytes = DEFAULT_THRESHOLD, providers = [], signal } = options;
	active(signal);
	check(typeof namespace === "string" && /^[a-z0-9_-]{1,64}$/.test(namespace), "namespace");
	check(isBytes(thresholdBytes) && thresholdBytes <= 16777216, "thresholdBytes");
	const registry = new Registry(providers);
	const local = await connect("hydra-files-v1-" + namespace, thresholdBytes, signal).catch((e) => {
		throw failure(e, signal);
	});
	try {
		active(signal);
		await registry.refresh(signal);
		active(signal);
	} catch (e) {
		local.close();
		throw failure(e, signal);
	}
	let closed = false;
	const pending = /* @__PURE__ */ new Set();
	async function run(task, signal) {
		if (closed) throw new StorageError("CLOSED", "Storage closed");
		active(signal);
		const job = (async () => task())();
		pending.add(job);
		try {
			return await job;
		} catch (e) {
			throw failure(e, signal);
		} finally {
			pending.delete(job);
		}
	}
	const inventory = async () => [...await local.list(), ...registry.list()];
	let tail = Promise.resolve();
	function serialize(task) {
		const result = tail.then(task);
		tail = result.then(() => {}, () => {});
		return result;
	}
	function withFile(file, use, signal) {
		return run(async () => {
			check(typeof use === "function", "use");
			if (typeof file === "string") return local.read(file, void 0, use, signal);
			check(file && typeof file === "object", "entry");
			if (file.backend === "provider") return use(await registry.open(file, signal));
			check(file.backend === "indexeddb" || file.backend === "opfs", "backend");
			return local.read(file.key, keyOf(file.version), use, signal);
		}, signal);
	}
	function validate(o) {
		check(o && typeof o === "object" && !Array.isArray(o), "options");
		if (o.expectedVersion != null) keyOf(o.expectedVersion);
	}
	return {
		save: (key, input, o = {}) => run(() => {
			validate(o);
			return local.save(key, input, o);
		}, o?.signal),
		get: (file, s) => withFile(file, async (data) => data, s),
		verify: (file, s) => run(() => {
			if (typeof file !== "string") check(file && (file.backend === "indexeddb" || file.backend === "opfs"), "local entry");
			return local.read(typeof file === "string" ? file : file.key, typeof file === "string" ? void 0 : keyOf(file.version), async () => true, s, true);
		}, s),
		withFile,
		remove: (key, o = {}) => run(() => {
			validate(o);
			return local.remove(key, o);
		}, o?.signal),
		list: () => run(inventory),
		find: (q) => run(async () => {
			check(q && typeof q === "object" && (q.key !== void 0 || q.provider !== void 0), "query");
			const { key, provider } = q;
			if (key !== void 0) keyOf(key);
			if (provider !== void 0) keyOf(provider);
			return (await inventory()).filter((e) => (key === void 0 || e.key === key) && (provider === void 0 || e.backend === "provider" && e.provider === provider));
		}),
		get unavailable() {
			return registry.issues();
		},
		refresh: (s) => run(() => serialize(() => registry.refresh(s)), s),
		importAsset: (provider, asset, open, s) => run(() => serialize(async () => {
			active(s);
			await registry.transfer(provider, asset, open, s);
			await registry.refresh();
		}), s),
		removeAsset: (provider, id, version, s) => run(() => serialize(async () => {
			active(s);
			await registry.remove(provider, id, version, s);
			await registry.refresh();
		}), s),
		async close() {
			closed = true;
			await Promise.allSettled([...pending]);
			local.close();
		}
	};
}
export { DEFAULT_THRESHOLD, StorageError, createFileStorage };
