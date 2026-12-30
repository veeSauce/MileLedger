type InsertMap<K, V> = {
  has(key: K): boolean
  get(key: K): V | undefined
  set(key: K, value: V): unknown
  getOrInsertComputed?: (key: K, callback: (key: K) => V) => V
}

function install<K, V>(proto: InsertMap<K, V>) {
  if (typeof proto.getOrInsertComputed === 'function') return
  proto.getOrInsertComputed = function getOrInsertComputed(key, callback) {
    if (this.has(key)) return this.get(key) as V
    const value = callback(key)
    this.set(key, value)
    return value
  }
}

install(Map.prototype as InsertMap<unknown, unknown>)
install(WeakMap.prototype as InsertMap<object, unknown>)
