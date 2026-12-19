/**
 * @file A person using the app.
 */
import T from "@lightstart/light/types";
import { defineModel } from "@lightstart/light/model";

const user = defineModel("user", {
  name: T.string({ required: true }),
  posts: T.many("post"),
});

export default user;
