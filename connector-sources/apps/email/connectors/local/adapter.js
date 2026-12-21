export default (operation, input) => {
  if (operation === "page") {
    return Math.min(input.limit, input.pageLimit)
  }
  if (operation === "search-page") {
    const matches = input.uids.filter(uid => !input.beforeUid || uid < input.beforeUid)
    return Array.from(new Set(matches)).sort((a, b) => b - a).slice(0, input.limit).reverse()
  }
  if (operation === "reply-chain") {
    const result = []
    const seen = new Set()
    input.ancestors.forEach((id, index) => {
      if (id !== input.parent && !seen.has(id)) {
        seen.add(id)
        result.push(index)
      }
    })
    return result
  }
  throw new Error("Unknown mailbox operation")
}
