/** The workspace voice, per language: root AGENTS.md "Prose style" as data. @type {Record<string, import("../../types.ts").Voice>} */
const voice = {
  en: {
    person: "you",
    register: "plain, declarative sentences; a section earns its length with information, not enthusiasm",
    rules: [
      "One idea per sentence.",
      "Say what a thing is; the reader does not need what it is not.",
      "No filler adjectives, no hedges, no rule-of-three padding.",
      "Numbers stated plainly.",
    ],
  },
  pt: {
    person: "você",
    register: "informal, direto, vocabulário de quem mora na cidade, sem gíria",
    rules: ["Uma ideia por frase.", "Diga o que a coisa é; sem contraste, sem hype.", "Nada de adjetivo de enfeite, nada de ressalva."],
  },
  es: {
    person: "tú",
    register: "español latinoamericano neutro, con una leve inclinación rioplatense en la elección de palabras (celular, plata, boleto, lindo, acá), sin vos, sin che, sin caricatura",
    rules: ["Una idea por oración.", "Di lo que la cosa es; sin contraste, sin promesas.", "Nada de adjetivos de relleno ni de muletillas."],
    avoid: ["vosotros", "coger", "vale", "móvil", "ordenador", "zumo", "vos", "che", "boludo"],
  },
};
export default voice;
