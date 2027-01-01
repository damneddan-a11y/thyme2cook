import * as recipe from './recipe.js';
import { convertRecipe } from './convert.js';
// app.js is a classic script, so hand it the shared helpers
Object.assign(window, recipe, { convertRecipe });
