/** @typedef {import("@lightstart/prove").Int} Int */

/**
 * @typedef {object} Person
 * @property {string} name
 * @property {Int} [age]
 * @property {"reader" | "writer"} role
 */

/**
 * @proven
 * @param {Person[]} people
 * @param {string} name
 * @returns {Person | null}
 */
export const find = (people, name) => people.find((person) => person.name === name) ?? null;

/**
 * @proven
 * @param {Person} person
 * @returns {string}
 */
export const label = ({ name, role, age = 0 }) => (role === "writer" && age > 17 ? `${name} (writer)` : name);

/**
 * @proven
 * @param {Person[]} people
 * @returns {Int}
 */
export const writers = (people) => people.filter((person) => person.role === "writer").length;

/**
 * @proven
 * @throws {Error} when nobody has that name
 * @param {Person[]} people
 * @param {string} name
 * @returns {Person}
 */
export const mustFind = (people, name) => {
  const found = find(people, name);
  if (found === null) throw new Error(`nobody is called ${name}`);
  return found;
};
