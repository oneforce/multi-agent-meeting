let globalCounter = 0;

export function createIdFactory(seed = "runtime") {
  let counter = 0;
  const safeSeed = String(seed).replace(/[^a-zA-Z0-9_-]/g, "_");
  return (prefix = safeSeed) => {
    counter += 1;
    return `${prefix}_${counter.toString().padStart(6, "0")}`;
  };
}

export function makeId(prefix = "id") {
  globalCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${globalCounter.toString(36)}`;
}
