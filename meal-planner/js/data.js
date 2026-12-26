/* Meal Planner — data: the meal collection and the matching functions.
 * Classic script; defines MP.meals:
 *
 *   MP.meals                     array of meal objects
 *     { id, name, type ('breakfast'|'lunch'|'dinner'),
 *       ingredients: [{ name, amount, unit }], tags: [like-words, lowercase] }
 *   MP.meals.suggest(likes, type, count, excludeIds)
 *     -> up to `count` meals of `type`, ranked by number of likes matched,
 *        then by name; ids in excludeIds are never returned; empty likes
 *        still returns meals.
 *   MP.meals.shoppingList(mealIds)
 *     -> [{ name, amount, unit }] over the given meals, one line per
 *        name+unit with amounts summed, sorted by name.
 *
 * Meals are real family meals with realistic ingredient amounts, looked
 * up online at build time (BBC Good Food, RecipeTin Eats, Allrecipes and
 * similar; amounts are for about 4 servings). Units: g, ml, piece, slice,
 * can, clove, tbsp, tsp. Ingredient names are written in one canonical
 * form per ingredient (e.g. always "chopped tomatoes", always "egg") so
 * the shopping list merges them into one line.
 *
 * Like matching: a like matches when every word of the like appears as
 * a whole word in the meal's tags or in any ingredient name (whole words,
 * so "pea" does not match "peanut"). Both sides are lowercased, split on non-alphanumerics
 * and singularized per word (ies->y, oes->o, trailing s dropped except
 * after ss/us), so 'peas' matches 'peas' but never 'peanut', and 'tomato'
 * matches 'chopped tomatoes'.
 */
(function () {
  'use strict';

  window.MP = window.MP || {};

  var meals = [
    /* ---------- breakfast ---------- */
    { id: 'pancakes', name: 'Pancakes', type: 'breakfast',
      ingredients: [
        { name: 'flour', amount: 100, unit: 'g' },
        { name: 'egg', amount: 2, unit: 'piece' },
        { name: 'milk', amount: 300, unit: 'ml' },
        { name: 'butter', amount: 15, unit: 'g' }
      ],
      tags: ['pancake', 'flour', 'egg', 'milk', 'butter', 'sweet'] },
    { id: 'scrambled-eggs-on-toast', name: 'Scrambled eggs on toast', type: 'breakfast',
      ingredients: [
        { name: 'egg', amount: 4, unit: 'piece' },
        { name: 'milk', amount: 30, unit: 'ml' },
        { name: 'butter', amount: 20, unit: 'g' },
        { name: 'bread', amount: 4, unit: 'slice' }
      ],
      tags: ['egg', 'scrambled', 'toast', 'bread', 'butter', 'quick'] },
    { id: 'cheese-omelette', name: 'Cheese omelette', type: 'breakfast',
      ingredients: [
        { name: 'egg', amount: 4, unit: 'piece' },
        { name: 'cheddar cheese', amount: 50, unit: 'g' },
        { name: 'butter', amount: 25, unit: 'g' }
      ],
      tags: ['omelette', 'egg', 'cheese', 'quick'] },
    { id: 'overnight-oats', name: 'Overnight oats with banana', type: 'breakfast',
      ingredients: [
        { name: 'oats', amount: 60, unit: 'g' },
        { name: 'milk', amount: 150, unit: 'ml' },
        { name: 'yogurt', amount: 60, unit: 'g' },
        { name: 'banana', amount: 1, unit: 'piece' },
        { name: 'honey', amount: 1, unit: 'tbsp' }
      ],
      tags: ['oats', 'oatmeal', 'milk', 'yogurt', 'banana', 'honey', 'healthy', 'no-cook'] },
    { id: 'yogurt-berry-bowl', name: 'Yogurt berry bowl', type: 'breakfast',
      ingredients: [
        { name: 'yogurt', amount: 200, unit: 'g' },
        { name: 'strawberries', amount: 150, unit: 'g' },
        { name: 'granola', amount: 40, unit: 'g' },
        { name: 'honey', amount: 1, unit: 'tbsp' }
      ],
      tags: ['yogurt', 'berries', 'strawberry', 'granola', 'honey', 'healthy', 'no-cook', 'sweet'] },
    { id: 'peanut-butter-banana-toast', name: 'Peanut butter banana toast', type: 'breakfast',
      ingredients: [
        { name: 'bread', amount: 4, unit: 'slice' },
        { name: 'peanut butter', amount: 60, unit: 'g' },
        { name: 'banana', amount: 2, unit: 'piece' }
      ],
      tags: ['toast', 'bread', 'peanut butter', 'banana', 'quick', 'sweet'] },
    { id: 'french-toast', name: 'French toast', type: 'breakfast',
      ingredients: [
        { name: 'bread', amount: 4, unit: 'slice' },
        { name: 'egg', amount: 2, unit: 'piece' },
        { name: 'milk', amount: 100, unit: 'ml' },
        { name: 'cinnamon', amount: 1, unit: 'tsp' },
        { name: 'butter', amount: 15, unit: 'g' }
      ],
      tags: ['french toast', 'bread', 'egg', 'milk', 'cinnamon', 'sweet'] },
    { id: 'breakfast-burrito', name: 'Breakfast burrito', type: 'breakfast',
      ingredients: [
        { name: 'tortilla', amount: 2, unit: 'piece' },
        { name: 'egg', amount: 4, unit: 'piece' },
        { name: 'cheddar cheese', amount: 40, unit: 'g' },
        { name: 'bell pepper', amount: 1, unit: 'piece' },
        { name: 'salsa', amount: 60, unit: 'g' }
      ],
      tags: ['burrito', 'tortilla', 'egg', 'cheese', 'pepper', 'salsa', 'mexican'] },
    { id: 'apple-cinnamon-porridge', name: 'Apple cinnamon porridge', type: 'breakfast',
      ingredients: [
        { name: 'oats', amount: 80, unit: 'g' },
        { name: 'milk', amount: 400, unit: 'ml' },
        { name: 'apple', amount: 2, unit: 'piece' },
        { name: 'cinnamon', amount: 1, unit: 'tsp' },
        { name: 'honey', amount: 1, unit: 'tbsp' }
      ],
      tags: ['porridge', 'oats', 'milk', 'apple', 'cinnamon', 'honey', 'healthy', 'warm'] },
    { id: 'muesli-with-fruit', name: 'Muesli with fruit', type: 'breakfast',
      ingredients: [
        { name: 'muesli', amount: 80, unit: 'g' },
        { name: 'milk', amount: 250, unit: 'ml' },
        { name: 'apple', amount: 1, unit: 'piece' },
        { name: 'banana', amount: 1, unit: 'piece' },
        { name: 'yogurt', amount: 100, unit: 'g' }
      ],
      tags: ['muesli', 'milk', 'apple', 'banana', 'yogurt', 'healthy', 'no-cook', 'quick'] },
    /* Breakfasts built around common family likes (chicken, potatoes,
     * carrots, peas). Real meals, amounts looked up online, ~4 servings. */
    { id: 'chicken-potato-hash', name: 'Chicken and potato hash', type: 'breakfast',
      ingredients: [
        { name: 'chicken breast', amount: 450, unit: 'g' },
        { name: 'potato', amount: 500, unit: 'g' },
        { name: 'onion', amount: 150, unit: 'g' },
        { name: 'bell pepper', amount: 2, unit: 'piece' },
        { name: 'olive oil', amount: 1, unit: 'tbsp' }
      ],
      tags: ['hash', 'chicken', 'potato', 'onion', 'pepper', 'breakfast', 'warm'] },
    { id: 'egg-and-pea-scramble', name: 'Egg and pea scramble', type: 'breakfast',
      ingredients: [
        { name: 'egg', amount: 6, unit: 'piece' },
        { name: 'peas', amount: 120, unit: 'g' },
        { name: 'butter', amount: 15, unit: 'g' },
        { name: 'bread', amount: 4, unit: 'slice' }
      ],
      tags: ['scramble', 'egg', 'peas', 'butter', 'bread', 'breakfast', 'quick'] },
    { id: 'bubble-and-squeak-with-carrot', name: 'Bubble and squeak with carrot', type: 'breakfast',
      ingredients: [
        { name: 'potato', amount: 600, unit: 'g' },
        { name: 'carrot', amount: 100, unit: 'g' },
        { name: 'onion', amount: 80, unit: 'g' },
        { name: 'butter', amount: 40, unit: 'g' }
      ],
      tags: ['bubble and squeak', 'potato', 'carrot', 'onion', 'butter', 'breakfast', 'warm'] },
    { id: 'potato-and-pea-frittata', name: 'Potato and pea frittata', type: 'breakfast',
      ingredients: [
        { name: 'egg', amount: 6, unit: 'piece' },
        { name: 'potato', amount: 300, unit: 'g' },
        { name: 'peas', amount: 150, unit: 'g' },
        { name: 'cheddar cheese', amount: 80, unit: 'g' },
        { name: 'onion', amount: 100, unit: 'g' },
        { name: 'olive oil', amount: 1, unit: 'tbsp' }
      ],
      tags: ['frittata', 'egg', 'potato', 'peas', 'cheese', 'onion', 'breakfast', 'warm'] },
    { id: 'chicken-and-carrot-congee', name: 'Chicken and carrot congee', type: 'breakfast',
      ingredients: [
        { name: 'rice', amount: 150, unit: 'g' },
        { name: 'chicken breast', amount: 300, unit: 'g' },
        { name: 'carrot', amount: 150, unit: 'g' },
        { name: 'chicken stock', amount: 2000, unit: 'ml' },
        { name: 'ginger', amount: 15, unit: 'g' },
        { name: 'soy sauce', amount: 1, unit: 'tbsp' }
      ],
      tags: ['congee', 'rice porridge', 'chicken', 'carrot', 'rice', 'ginger', 'stock', 'breakfast', 'warm', 'asian'] },

    /* ---------- lunch ---------- */
    { id: 'greek-salad', name: 'Greek salad', type: 'lunch',
      ingredients: [
        { name: 'cucumber', amount: 200, unit: 'g' },
        { name: 'tomatoes', amount: 350, unit: 'g' },
        { name: 'feta', amount: 200, unit: 'g' },
        { name: 'olives', amount: 80, unit: 'g' },
        { name: 'red onion', amount: 70, unit: 'g' },
        { name: 'olive oil', amount: 2, unit: 'tbsp' }
      ],
      tags: ['salad', 'greek', 'cucumber', 'tomato', 'feta', 'olives', 'onion', 'vegetarian', 'healthy', 'no-cook'] },
    { id: 'chicken-quesadilla', name: 'Chicken quesadilla', type: 'lunch',
      ingredients: [
        { name: 'tortilla', amount: 4, unit: 'piece' },
        { name: 'cheddar cheese', amount: 200, unit: 'g' },
        { name: 'chicken breast', amount: 400, unit: 'g' },
        { name: 'bell pepper', amount: 1, unit: 'piece' }
      ],
      tags: ['quesadilla', 'tortilla', 'cheese', 'chicken', 'pepper', 'mexican'] },
    { id: 'hummus-veggie-wrap', name: 'Hummus veggie wrap', type: 'lunch',
      ingredients: [
        { name: 'tortilla', amount: 4, unit: 'piece' },
        { name: 'hummus', amount: 120, unit: 'g' },
        { name: 'cucumber', amount: 100, unit: 'g' },
        { name: 'carrot', amount: 100, unit: 'g' }
      ],
      tags: ['wrap', 'tortilla', 'hummus', 'cucumber', 'carrot', 'vegetarian', 'vegan', 'healthy', 'no-cook'] },
    { id: 'egg-fried-rice', name: 'Egg fried rice', type: 'lunch',
      ingredients: [
        { name: 'rice', amount: 600, unit: 'g' },
        { name: 'egg', amount: 3, unit: 'piece' },
        { name: 'soy sauce', amount: 2, unit: 'tbsp' },
        { name: 'peas', amount: 100, unit: 'g' },
        { name: 'carrot', amount: 80, unit: 'g' }
      ],
      tags: ['fried rice', 'rice', 'egg', 'soy sauce', 'peas', 'carrot', 'asian', 'quick'] },
    { id: 'tomato-soup-with-bread', name: 'Tomato soup with bread', type: 'lunch',
      ingredients: [
        { name: 'chopped tomatoes', amount: 800, unit: 'g' },
        { name: 'onion', amount: 150, unit: 'g' },
        { name: 'garlic', amount: 2, unit: 'clove' },
        { name: 'vegetable stock', amount: 500, unit: 'ml' },
        { name: 'bread', amount: 4, unit: 'slice' },
        { name: 'olive oil', amount: 1, unit: 'tbsp' }
      ],
      tags: ['soup', 'tomato', 'onion', 'garlic', 'bread', 'vegetarian', 'warm'] },
    { id: 'tuna-pasta-salad', name: 'Tuna pasta salad', type: 'lunch',
      ingredients: [
        { name: 'pasta', amount: 300, unit: 'g' },
        { name: 'tuna', amount: 2, unit: 'can' },
        { name: 'sweetcorn', amount: 150, unit: 'g' },
        { name: 'cucumber', amount: 100, unit: 'g' },
        { name: 'mayonnaise', amount: 4, unit: 'tbsp' }
      ],
      tags: ['pasta', 'tuna', 'sweetcorn', 'cucumber', 'mayonnaise', 'salad'] },
    { id: 'chicken-caesar-wrap', name: 'Chicken caesar wrap', type: 'lunch',
      ingredients: [
        { name: 'tortilla', amount: 4, unit: 'piece' },
        { name: 'chicken breast', amount: 300, unit: 'g' },
        { name: 'lettuce', amount: 100, unit: 'g' },
        { name: 'parmesan', amount: 40, unit: 'g' },
        { name: 'caesar dressing', amount: 4, unit: 'tbsp' }
      ],
      tags: ['wrap', 'chicken', 'caesar', 'lettuce', 'parmesan', 'tortilla'] },
    { id: 'baked-potato-with-beans', name: 'Baked potato with beans', type: 'lunch',
      ingredients: [
        { name: 'potato', amount: 4, unit: 'piece' },
        { name: 'baked beans', amount: 2, unit: 'can' },
        { name: 'cheddar cheese', amount: 60, unit: 'g' },
        { name: 'butter', amount: 20, unit: 'g' }
      ],
      tags: ['potato', 'baked beans', 'cheese', 'butter', 'vegetarian', 'quick'] },
    { id: 'pesto-pasta', name: 'Pesto pasta', type: 'lunch',
      ingredients: [
        { name: 'pasta', amount: 300, unit: 'g' },
        { name: 'pesto', amount: 100, unit: 'g' },
        { name: 'cherry tomatoes', amount: 200, unit: 'g' },
        { name: 'parmesan', amount: 30, unit: 'g' }
      ],
      tags: ['pasta', 'pesto', 'tomato', 'parmesan', 'vegetarian', 'quick'] },
    { id: 'lentil-vegetable-soup', name: 'Lentil vegetable soup', type: 'lunch',
      ingredients: [
        { name: 'onion', amount: 150, unit: 'g' },
        { name: 'carrot', amount: 200, unit: 'g' },
        { name: 'celery', amount: 150, unit: 'g' },
        { name: 'potato', amount: 400, unit: 'g' },
        { name: 'lentils', amount: 200, unit: 'g' },
        { name: 'vegetable stock', amount: 1500, unit: 'ml' }
      ],
      tags: ['soup', 'lentils', 'carrot', 'celery', 'potato', 'onion', 'vegetarian', 'vegan', 'healthy', 'warm'] },

    /* ---------- dinner ---------- */
    { id: 'spaghetti-bolognese', name: 'Spaghetti bolognese', type: 'dinner',
      ingredients: [
        { name: 'spaghetti', amount: 400, unit: 'g' },
        { name: 'minced beef', amount: 500, unit: 'g' },
        { name: 'onion', amount: 100, unit: 'g' },
        { name: 'garlic', amount: 2, unit: 'clove' },
        { name: 'chopped tomatoes', amount: 400, unit: 'g' },
        { name: 'tomato paste', amount: 2, unit: 'tbsp' }
      ],
      tags: ['spaghetti', 'bolognese', 'beef', 'pasta', 'tomato', 'onion', 'garlic', 'italian'] },
    { id: 'chicken-stir-fry', name: 'Chicken stir fry with rice', type: 'dinner',
      ingredients: [
        { name: 'chicken breast', amount: 500, unit: 'g' },
        { name: 'broccoli', amount: 340, unit: 'g' },
        { name: 'bell pepper', amount: 1, unit: 'piece' },
        { name: 'soy sauce', amount: 3, unit: 'tbsp' },
        { name: 'garlic', amount: 2, unit: 'clove' },
        { name: 'rice', amount: 300, unit: 'g' }
      ],
      tags: ['stir fry', 'chicken', 'broccoli', 'pepper', 'soy sauce', 'rice', 'asian', 'quick'] },
    { id: 'fish-fingers-chips-and-peas', name: 'Fish fingers, chips and peas', type: 'dinner',
      ingredients: [
        { name: 'white fish', amount: 600, unit: 'g' },
        { name: 'potato', amount: 800, unit: 'g' },
        { name: 'peas', amount: 250, unit: 'g' },
        { name: 'breadcrumbs', amount: 100, unit: 'g' },
        { name: 'egg', amount: 1, unit: 'piece' },
        { name: 'flour', amount: 50, unit: 'g' }
      ],
      tags: ['fish', 'fish fingers', 'chips', 'peas', 'potato', 'family', 'kid-friendly'] },
    { id: 'margherita-pizza', name: 'Margherita pizza', type: 'dinner',
      ingredients: [
        { name: 'flour', amount: 500, unit: 'g' },
        { name: 'water', amount: 325, unit: 'ml' },
        { name: 'yeast', amount: 7, unit: 'g' },
        { name: 'mozzarella', amount: 300, unit: 'g' },
        { name: 'chopped tomatoes', amount: 400, unit: 'g' },
        { name: 'fresh basil', amount: 15, unit: 'g' },
        { name: 'olive oil', amount: 1, unit: 'tbsp' }
      ],
      tags: ['pizza', 'mozzarella', 'tomato', 'basil', 'flour', 'italian', 'vegetarian', 'family'] },
    { id: 'beef-chili-con-carne', name: 'Beef chili con carne', type: 'dinner',
      ingredients: [
        { name: 'minced beef', amount: 500, unit: 'g' },
        { name: 'onion', amount: 180, unit: 'g' },
        { name: 'chopped tomatoes', amount: 400, unit: 'g' },
        { name: 'kidney beans', amount: 410, unit: 'g' },
        { name: 'rice', amount: 300, unit: 'g' },
        { name: 'chili powder', amount: 2, unit: 'tsp' }
      ],
      tags: ['chili', 'beef', 'beans', 'tomato', 'rice', 'mexican', 'spicy'] },
    { id: 'chicken-curry-with-rice', name: 'Chicken curry with rice', type: 'dinner',
      ingredients: [
        { name: 'chicken breast', amount: 600, unit: 'g' },
        { name: 'onion', amount: 150, unit: 'g' },
        { name: 'garlic', amount: 3, unit: 'clove' },
        { name: 'curry paste', amount: 3, unit: 'tbsp' },
        { name: 'coconut milk', amount: 400, unit: 'ml' },
        { name: 'spinach', amount: 100, unit: 'g' },
        { name: 'rice', amount: 300, unit: 'g' }
      ],
      tags: ['curry', 'chicken', 'coconut milk', 'rice', 'spinach', 'indian', 'spicy'] },
    { id: 'lentil-shepherds-pie', name: 'Lentil shepherds pie', type: 'dinner',
      ingredients: [
        { name: 'lentils', amount: 250, unit: 'g' },
        { name: 'potato', amount: 800, unit: 'g' },
        { name: 'carrot', amount: 200, unit: 'g' },
        { name: 'onion', amount: 150, unit: 'g' },
        { name: 'peas', amount: 100, unit: 'g' },
        { name: 'butter', amount: 30, unit: 'g' },
        { name: 'milk', amount: 100, unit: 'ml' }
      ],
      tags: ['shepherds pie', 'lentils', 'potato', 'carrot', 'peas', 'vegetarian', 'warm'] },
    { id: 'beef-meatballs-with-pasta', name: 'Beef meatballs with pasta', type: 'dinner',
      ingredients: [
        { name: 'minced beef', amount: 500, unit: 'g' },
        { name: 'breadcrumbs', amount: 50, unit: 'g' },
        { name: 'egg', amount: 1, unit: 'piece' },
        { name: 'pasta', amount: 400, unit: 'g' },
        { name: 'chopped tomatoes', amount: 400, unit: 'g' },
        { name: 'parmesan', amount: 40, unit: 'g' },
        { name: 'garlic', amount: 2, unit: 'clove' }
      ],
      tags: ['meatballs', 'beef', 'pasta', 'tomato', 'parmesan', 'italian', 'family'] },
    { id: 'salmon-with-roasted-vegetables', name: 'Salmon with roasted vegetables', type: 'dinner',
      ingredients: [
        { name: 'salmon fillet', amount: 4, unit: 'piece' },
        { name: 'potato', amount: 600, unit: 'g' },
        { name: 'broccoli', amount: 300, unit: 'g' },
        { name: 'carrot', amount: 200, unit: 'g' },
        { name: 'olive oil', amount: 2, unit: 'tbsp' },
        { name: 'lemon', amount: 1, unit: 'piece' }
      ],
      tags: ['salmon', 'fish', 'potato', 'broccoli', 'carrot', 'lemon', 'healthy'] },
    { id: 'vegetable-fajitas', name: 'Vegetable fajitas', type: 'dinner',
      ingredients: [
        { name: 'tortilla', amount: 6, unit: 'piece' },
        { name: 'bell pepper', amount: 3, unit: 'piece' },
        { name: 'onion', amount: 300, unit: 'g' },
        { name: 'black beans', amount: 400, unit: 'g' },
        { name: 'cheddar cheese', amount: 100, unit: 'g' },
        { name: 'salsa', amount: 100, unit: 'g' }
      ],
      tags: ['fajitas', 'tortilla', 'pepper', 'onion', 'beans', 'cheese', 'mexican', 'vegetarian'] }
  ];

  /* Singularize one lowercase word: ies->y (strawberries->strawberry),
   * oes->o (tomatoes->tomato), trailing s dropped (peas->pea) except
   * after ss/us (hummus stays hummus). */
  function singular(word) {
    if (word.length > 3 && /ies$/.test(word)) return word.slice(0, -3) + 'y';
    if (word.length > 3 && /oes$/.test(word)) return word.slice(0, -2);
    if (word.length > 1 && /s$/.test(word) && !/(ss|us)$/.test(word)) return word.slice(0, -1);
    return word;
  }

  /* Lowercase, split on non-alphanumerics, singularize each word. */
  function words(text) {
    return String(text).toLowerCase().split(/[^a-z0-9]+/)
      .filter(function (w) { return w.length > 0; })
      .map(singular);
  }

  /* A like matches when every one of its words appears as a whole word
   * in the meal's tags or in any ingredient name (word sets, not
   * substrings: 'pea' never matches 'peanut'). */
  function likeMatches(meal, like) {
    var needle = words(like);
    if (!needle.length) return false;
    var haystacks = meal.tags.map(words);
    meal.ingredients.forEach(function (ing) { haystacks.push(words(ing.name)); });
    return haystacks.some(function (hay) {
      return needle.every(function (w) { return hay.indexOf(w) !== -1; });
    });
  }

  function findMeal(id) {
    for (var i = 0; i < meals.length; i++) {
      if (meals[i].id === id) return meals[i];
    }
    return null;
  }

  /* Up to `count` meals of `type`, ranked by number of likes matched
   * (most first), then by name (A-Z). Excluded ids are never returned.
   * Empty likes still returns meals (all scores 0, ordered by name). */
  meals.suggest = function (likes, type, count, excludeIds) {
    likes = Array.isArray(likes) ? likes : [];
    excludeIds = Array.isArray(excludeIds) ? excludeIds : [];
    if (count == null) count = 3;
    var excluded = {};
    excludeIds.forEach(function (id) { excluded[id] = true; });
    var scored = [];
    meals.forEach(function (meal) {
      if (meal.type !== type || excluded[meal.id]) return;
      var score = 0;
      likes.forEach(function (like) { if (likeMatches(meal, like)) score++; });
      scored.push({ meal: meal, score: score });
    });
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (a.meal.name < b.meal.name) return -1;
      if (a.meal.name > b.meal.name) return 1;
      return 0;
    });
    return scored.slice(0, count).map(function (entry) { return entry.meal; });
  };

  /* One line per ingredient name+unit over the given meals, amounts
   * summed (singular/plural spellings of the same name merge), sorted
   * by name. Unknown meal ids are ignored. */
  meals.shoppingList = function (mealIds) {
    var lines = {};
    var order = [];
    (Array.isArray(mealIds) ? mealIds : []).forEach(function (id) {
      var meal = findMeal(id);
      if (!meal) return;
      meal.ingredients.forEach(function (ing) {
        var key = words(ing.name).join(' ') + '|' + ing.unit;
        if (!lines[key]) {
          lines[key] = { name: ing.name, amount: 0, unit: ing.unit };
          order.push(key);
        }
        lines[key].amount = Math.round((lines[key].amount + ing.amount) * 100) / 100;
      });
    });
    var list = order.map(function (key) { return lines[key]; });
    list.sort(function (a, b) {
      if (a.name < b.name) return -1;
      if (a.name > b.name) return 1;
      return 0;
    });
    return list;
  };

  MP.meals = meals;
})();
