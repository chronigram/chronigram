import { expect, test } from "bun:test";

import { letterboxTreatment } from "./letterbox";

test("letterboxTreatment transparent provides contain placeholder mode without frame class", () => {
  const treatment = letterboxTreatment("transparent");
  expect(treatment.placeholder).toBe("contain");
  expect(treatment.frameClassName).toBeUndefined();
});

test("letterboxTreatment blur provides cover placeholder mode without frame class", () => {
  const treatment = letterboxTreatment("blur");
  expect(treatment.placeholder).toBe("cover");
  expect(treatment.frameClassName).toBeUndefined();
});

test("letterboxTreatment black provides none placeholder mode and fixed black frame class", () => {
  const treatment = letterboxTreatment("black");
  expect(treatment.placeholder).toBe("none");
  expect(treatment.frameClassName).toBe("bg-black");
});

test("letterboxTreatment white provides none placeholder mode and fixed white frame class", () => {
  const treatment = letterboxTreatment("white");
  expect(treatment.placeholder).toBe("none");
  expect(treatment.frameClassName).toBe("bg-white");
});

test("letterboxTreatment invert provides none placeholder mode and contrasting frame class", () => {
  const treatment = letterboxTreatment("invert");
  expect(treatment.placeholder).toBe("none");
  expect(treatment.frameClassName).toBe("bg-black dark:bg-white");
});

test("letterboxTreatment defaults to transparent treatment when no style is specified", () => {
  const treatment = letterboxTreatment();
  expect(treatment.placeholder).toBe("contain");
  expect(treatment.frameClassName).toBeUndefined();
});
