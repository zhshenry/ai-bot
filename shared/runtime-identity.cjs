const LEGACY_PREFIX = "OMB_";
const RETIRED_PREFIXES = ["OPENMAUSBOT_", "MAUSBOT_"];

function normalizeRuntimeEnvironment(environment) {
  for (const name of Object.keys(environment)) {
    const upperName = name.toUpperCase();
    if (upperName.startsWith(LEGACY_PREFIX)) {
      const current = `AI_BOT_${upperName.slice(LEGACY_PREFIX.length)}`;
      if (environment[current] === undefined) environment[current] = environment[name];
      delete environment[name];
    } else if (RETIRED_PREFIXES.some((prefix) => upperName.startsWith(prefix))) {
      delete environment[name];
    }
  }
  return environment;
}

exports.normalizeRuntimeEnvironment = normalizeRuntimeEnvironment;
normalizeRuntimeEnvironment(process.env);
