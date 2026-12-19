import T from "@lightstart/light/types";
import { defineModel } from "@lightstart/light/model";

const note = defineModel("note", {
  title: T.string({ required: true }),
  at: T.datetime(),
});

export default note;
