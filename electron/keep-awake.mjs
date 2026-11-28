export function reachableForKeepAwake(state) {
  return state?.enabled === true && !state.error;
}
