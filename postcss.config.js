import autoprefixer from "autoprefixer";
import tailwindcss from "tailwindcss";
import look from "./postcss-look.js";

export default {
  plugins: [tailwindcss(), look(), autoprefixer()],
};
