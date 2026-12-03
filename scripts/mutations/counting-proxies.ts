// Mutations of test/counting-proxies.ts (ADR 0093).
import type { Mutation } from "../mutations";

export const mutations: Mutation[] = [
  {
    name: "getters-installed-one-level-deep",
    breaks: "a `$reads` getter is installed on the object a proxy is made of alone, so a boundary check reading a nested field by its descriptor meets the spec, a plain object (#2675)",
    file: "test/counting-proxies.ts",
    find: "      } else getters(spec);\n",
    replace: "      }\n",
    tests: ["test/oracle-c.test.ts", "-t", "a getter's field is an accessor by its descriptor at any depth"],
  },
  {
    name: "getters-never-installed",
    breaks: "no `$reads` property is made a getter, so a field's every read gives the spec itself (#2403)",
    file: "test/counting-proxies.ts",
    find: "    getters(value);\n    const keys = Object.keys(value);\n",
    replace: "    const keys = Object.keys(value);\n",
    tests: ["test/oracle-c.test.ts", "-t", "a getter's field is an accessor by its descriptor at any depth"],
  },
];
