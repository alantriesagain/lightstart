import T from "@lightstart/light/types";
import { defineModel } from "@lightstart/light/model";

const post = defineModel("post", {
  $store: "device",
  author: T.belongs("user", "authorId"),
  title: T.string(),
});

export default post;
