/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { THEME_GROUPS, themeTypeFor } from "@/lib/grok-build-boston-theme-groups";

describe("Grok Build theme types", () => {
  it("puts a real suggestion into one of the ideas and drops gibberish", () => {
    expect(themeTypeFor("Building Healthcare Data Agents")).toBe("Health and science");
    expect(themeTypeFor("Building AI agents for finance and trading with Grok")).toBe("Work and money");
    expect(themeTypeFor("Grok agents for Boston civic life")).toBe("Boston");
    expect(themeTypeFor("Swarm of Agents")).toBe("Agents");
    expect(themeTypeFor("Cybersecurity")).toBe("Security");
    expect(themeTypeFor("Rockets")).toBe("Space and robots");
    expect(themeTypeFor("Holidays")).toBe("A seasonal theme");
    expect(themeTypeFor("Gaming")).toBe("Games and play");
    expect(themeTypeFor("Useful superintelligence")).toBe("Agents");
    expect(themeTypeFor("social engendering")).toBe("Security");
    expect(themeTypeFor("Make It Weird")).toBe("Learning and making");
    expect(themeTypeFor("I vote for a Starship theme")).toBe("Space and robots");
    expect(themeTypeFor("mario kart nintendo 64")).toBe("Games and play");
    expect(themeTypeFor("Getting around: T delays, bike routes, parking, or snow-day closures")).toBe("Boston");
    expect(themeTypeFor("Pharmacy")).toBe("Health and science");
    expect(themeTypeFor("Nutrition")).toBe("Health and science");
    expect(themeTypeFor("AI safety")).toBe("Security");
    expect(themeTypeFor("Laser tag")).toBe("Games and play");
    expect(themeTypeFor("Aviation Theme")).toBe("Space and robots");
    expect(themeTypeFor("Founder")).toBe("Work and money");
    expect(themeTypeFor("NBU")).toBe("Work and money");
    expect(themeTypeFor("Rust rewrites")).toBe("Learning and making");
    expect(themeTypeFor("Evals")).toBe("Agents");
    expect(themeTypeFor("Seasonal")).toBe("A seasonal theme");
    expect(themeTypeFor("Real estate")).toBe("Boston");
    expect(
      themeTypeFor(
        "Building something with Grok that solves the everyday frustrations of living in Boston, whether it's unpredictable MBTA schedules, expensive housing, finding parking, or navigating the city during winters."
      )
    ).toBe("Boston");
    expect(themeTypeFor("Get AI Off the Screen. Build anything that uses Grok to sense or do something in the real world.")).toBe(
      "Space and robots"
    );
    expect(themeTypeFor("XR!")).toBe("Space and robots");
    expect(themeTypeFor("Evolution")).toBe("Health and science");
    for (const sample of ["Ducks", ".", "I’m not sure", "Idk", "kitties", "Put socks on and olive oil in the floor", "Unsure", "Baked beans", "Vibes", "AI", "Build"]) {
      expect(themeTypeFor(sample)).toBeNull();
    }
    for (const name of THEME_GROUPS) {
      expect(name).not.toBe("No fixed theme");
    }
  });
});
