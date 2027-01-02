// Starts the app. It is its own file so that main.js is always asked for by the same name ("./main.js"), here and in the page
// modules: the import map in index.html then gives every file of one version the same ?v= — two copies of main.js would be two apps.
import "./main.js";
