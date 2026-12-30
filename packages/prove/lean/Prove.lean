import Lean

/-! JavaScript's whole numbers and arrays, the runs that use them, and the rules that prove them. -/
namespace Js

/-- Why a run is not safe. -/
inductive Unsafe
  | inexact | outside | zero
  deriving Repr, DecidableEq

/-- A run of JavaScript: a value, or the first unsafe thing it did. -/
abbrev Run := Except Unsafe

/-- A whole number JavaScript represents exactly: within `Number.MAX_SAFE_INTEGER` of zero. -/
@[grind] def IsInt (z : Int) : Prop := -9007199254740991 ≤ z ∧ z ≤ 9007199254740991

instance (z : Int) : Decidable (IsInt z) := by unfold IsInt; infer_instance

/-- An array of whole numbers. -/
def Ints (a : Array Int) : Prop := ∀ x ∈ a, IsInt x

/-- A JavaScript array holds fewer than 2^32 items. -/
@[grind] def Fits (a : Array α) : Prop := (a.size : Int) < 4294967296

/-! ## Operations. The first argument is the place in the source, kept for the report. -/

def exact (z : Int) : Run Int := if IsInt z then pure z else throw .inexact
def add (_at : Nat) (a b : Int) : Run Int := exact (a + b)
def sub (_at : Nat) (a b : Int) : Run Int := exact (a - b)
def mul (_at : Nat) (a b : Int) : Run Int := exact (a * b)
/-- `Math.floor(a / b)` -/
def idiv (_at : Nat) (a b : Int) : Run Int := if b = 0 then throw .zero else exact (a.fdiv b)
/-- `a % b`, with the sign of `a`. -/
def rem (_at : Nat) (a b : Int) : Run Int := if b = 0 then throw .zero else pure (a.tmod b)
/-- `a.length` -/
def length (_at : Nat) (a : Array α) : Run Int := exact a.size
/-- `a[i]` -/
def get (_at : Nat) (a : Array α) (i : Int) : Run α :=
  if h : 0 ≤ i ∧ i < a.size then pure (a[i.toNat]'(by omega)) else throw .outside
/-- `a[i] = x`, for an item the array has. -/
def set (_at : Nat) (a : Array α) (i : Int) (x : α) : Run (Array α) :=
  if h : 0 ≤ i ∧ i < a.size then pure (a.set i.toNat x (by omega)) else throw .outside

/-- How a turn that may return ends. -/
inductive Step (ρ σ : Type)
  | ret (value : ρ) | next (state : σ)

/-- `n` turns. `inv` is what a proof may use about the state before turn `k`; a run ignores it. -/
def loop (_at : Nat) (n : Nat) (_inv : Nat → σ → Prop) (body : Nat → σ → Run σ) (s : σ) : Run σ :=
  go n 0 s
where
  go : Nat → Nat → σ → Run σ
  | 0, _, s => pure s
  | left + 1, k, s => do go left (k + 1) (← body k s)

/-- `n` turns, any of which may return. -/
def loopRet (_at : Nat) (n : Nat) (_inv : Nat → σ → Prop) (body : Nat → σ → Run (Step ρ σ)) (s : σ) :
    Run (Step ρ σ) :=
  go n 0 s
where
  go : Nat → Nat → σ → Run (Step ρ σ)
  | 0, _, s => pure (.next s)
  | left + 1, k, s => do
    match ← body k s with
    | .ret r => pure (.ret r)
    | .next s => go left (k + 1) s

/-- The turns of `for (let i = lo; i < hi; i++)`. -/
@[grind] def turns (lo hi : Int) : Nat := (hi - lo).toNat

/-! ## Rules -/

/-- What every proof states: the run ends, is safe, and its result satisfies the rule. -/
def Proven (run : Run α) (rule : α → Prop) : Prop := ∃ a, run = .ok a ∧ rule a

/-- What a goal is for, and its place in the source. -/
inductive Goal
  | exact | inside | zero | start | turn | result | claim
  deriving Repr
def At (_ : Goal) (_ : Nat) (p : Prop) : Prop := p

theorem Proven.pure {Q : α → Prop} (h : Q a) : Proven (pure a) Q := ⟨a, rfl, h⟩

theorem Proven.bind {x : Run α} {f : α → Run β} {Q : β → Prop}
    (h : Proven x fun a => Proven (f a) Q) : Proven (x >>= f) Q := by
  obtain ⟨a, rfl, b, e, q⟩ := h; exact ⟨b, e, q⟩

theorem Proven.ite {c : Prop} [Decidable c] {x y : Run α} {Q : α → Prop}
    (h : c → Proven x Q) (h' : ¬c → Proven y Q) : Proven (if c then x else y) Q := by
  split
  · exact h ‹_›
  · exact h' ‹_›

theorem Proven.exact {Q : Int → Prop} (h : IsInt z) (q : IsInt z → Q z) : Proven (exact z) Q :=
  ⟨z, by simp [Js.exact, h]; rfl, q h⟩

theorem Proven.add {Q : Int → Prop} (h : At .exact n (IsInt (a + b))) (q : IsInt (a + b) → Q (a + b)) :
    Proven (add n a b) Q := .exact h q
theorem Proven.sub {Q : Int → Prop} (h : At .exact n (IsInt (a - b))) (q : IsInt (a - b) → Q (a - b)) :
    Proven (sub n a b) Q := .exact h q
theorem Proven.mul {Q : Int → Prop} (h : At .exact n (IsInt (a * b))) (q : IsInt (a * b) → Q (a * b)) :
    Proven (mul n a b) Q := .exact h q
theorem Proven.length {a : Array α} {Q : Int → Prop} (h : At .exact n (IsInt a.size))
    (q : IsInt a.size → Q a.size) : Proven (length n a) Q := .exact h q

theorem Proven.idiv {Q : Int → Prop} (z : At .zero n (b ≠ 0)) (h : b ≠ 0 → At .exact n (IsInt (a.fdiv b)))
    (q : b ≠ 0 → IsInt (a.fdiv b) → Q (a.fdiv b)) : Proven (idiv n a b) Q := by
  have z : b ≠ 0 := z
  unfold Js.idiv; rw [ite_eq_right z]; exact .exact (h z) (q z)

theorem Proven.rem {Q : Int → Prop} (z : At .zero n (b ≠ 0)) (q : b ≠ 0 → Q (a.tmod b)) :
    Proven (rem n a b) Q := by
  have z : b ≠ 0 := z
  unfold Js.rem; rw [ite_eq_right z]; exact .pure (q z)

theorem Proven.get {a : Array α} {i : Int} {Q : α → Prop} (h : At .inside n (0 ≤ i ∧ i < a.size))
    (q : (h : 0 ≤ i ∧ i < a.size) → Q (a[i.toNat]'(by omega))) : Proven (get n a i) Q := by
  have h : 0 ≤ i ∧ i < a.size := h
  unfold Js.get; rw [dite_eq_left h]; exact .pure (q h)

theorem Proven.set {a : Array α} {i : Int} {Q : Array α → Prop} (h : At .inside n (0 ≤ i ∧ i < a.size))
    (q : (h : 0 ≤ i ∧ i < a.size) → Q (a.set i.toNat x (by omega))) : Proven (set n a i x) Q := by
  have h : 0 ≤ i ∧ i < a.size := h
  unfold Js.set; rw [dite_eq_left h]; exact .pure (q h)

theorem Proven.loop {inv : Nat → σ → Prop} {body : Nat → σ → Run σ} {Q : σ → Prop}
    (start : At .start at_ (inv 0 s))
    (turn : ∀ k s, k < n → inv k s → Proven (body k s) fun s => At .turn at_ (inv (k + 1) s))
    (after : ∀ s, inv n s → Q s) : Proven (loop at_ n inv body s) Q := by
  suffices ∀ left k s, k + left = n → inv k s → Proven (loop.go body left k s) Q from
    this n 0 s (by omega) start
  intro left
  induction left with
  | zero => intro k s e h; exact .pure (after s (by simpa [← e] using h))
  | succ left ih =>
    intro k s e h
    obtain ⟨t, r, q⟩ := turn k s (by omega) h
    exact .bind ⟨t, r, ih (k + 1) t (by omega) q⟩

theorem Proven.loopRet {inv : Nat → σ → Prop} {body : Nat → σ → Run (Step ρ σ)} {Q : Step ρ σ → Prop}
    (start : At .start at_ (inv 0 s))
    (turn : ∀ k s, k < n → inv k s → Proven (body k s) fun
      | .ret r => Q (.ret r)
      | .next s => At .turn at_ (inv (k + 1) s))
    (after : ∀ s, inv n s → Q (.next s)) : Proven (loopRet at_ n inv body s) Q := by
  suffices ∀ left k s, k + left = n → inv k s → Proven (loopRet.go body left k s) Q from
    this n 0 s (by omega) start
  intro left
  induction left with
  | zero => intro k s e h; exact .pure (after s (by simpa [← e] using h))
  | succ left ih =>
    intro k s e h
    obtain ⟨t, r, q⟩ := turn k s (by omega) h
    refine .bind ⟨t, r, ?_⟩
    cases t with
    | ret r => exact .pure q
    | next t => exact ih (k + 1) t (by omega) q

/-! ## Facts the automation uses -/

/-- `Math.floor(a / b)` and `a % b` put `a` back together. -/
theorem idiv_facts (a b : Int) (hb : 0 < b) :
    b * a.fdiv b ≤ a ∧ a < b * a.fdiv b + b ∧ (0 ≤ a → 0 ≤ a.fdiv b ∧ a.fdiv b ≤ a)
      ∧ (a < 0 → a ≤ a.fdiv b ∧ a.fdiv b < 0) := by
  have h1 : a.fdiv b = a / b := Int.fdiv_eq_ediv_of_nonneg a (by omega)
  have h3 := Int.mul_ediv_add_emod a b
  have h4 := Int.emod_nonneg a (by omega : b ≠ 0)
  have h5 := Int.emod_lt_of_pos a hb
  rw [h1]
  refine ⟨by omega, by omega, fun ha => ⟨Int.ediv_nonneg ha (by omega), Int.ediv_le_self b ha⟩, fun ha => ?_⟩
  have h6 : a / b < 0 := Int.ediv_neg_of_neg_of_pos ha hb
  refine ⟨?_, h6⟩
  have : (b - 1) * (a / b) ≤ (b - 1) * -1 := Int.mul_le_mul_of_nonneg_left (by omega) (by omega)
  rw [Int.sub_mul] at this
  generalize b * (a / b) = p at *
  omega

theorem rem_facts (a b : Int) (hb : 0 < b) :
    -b < a.tmod b ∧ a.tmod b < b ∧ (0 ≤ a → 0 ≤ a.tmod b ∧ a.tmod b ≤ a ∧ b * a.fdiv b + a.tmod b = a)
      ∧ (a ≤ 0 → a.tmod b ≤ 0 ∧ a ≤ a.tmod b) := by
  have h1 : a.fdiv b = a / b := Int.fdiv_eq_ediv_of_nonneg a (by omega)
  have key : ∀ c : Int, 0 ≤ c → 0 ≤ c.tmod b ∧ c.tmod b < b ∧ c.tmod b ≤ c ∧ b * (c / b) + c.tmod b = c := by
    intro c hc
    rw [Int.tmod_eq_emod_of_nonneg hc]
    have h3 := Int.mul_ediv_add_emod c b
    have := Int.mul_nonneg (by omega : 0 ≤ b) (Int.ediv_nonneg hc (by omega : 0 ≤ b))
    exact ⟨Int.emod_nonneg c (by omega), Int.emod_lt_of_pos c hb, by omega, h3⟩
  have neg : (-a).tmod b = -(a.tmod b) := Int.neg_tmod a b
  rw [h1]
  by_cases ha : 0 ≤ a
  · have := key a ha; refine ⟨by omega, by omega, fun _ => ⟨by omega, by omega, by omega⟩, fun _ => ⟨by omega, by omega⟩⟩
  · have := key (-a) (by omega); rw [neg] at this
    exact ⟨by omega, by omega, fun _ => by omega, fun _ => ⟨by omega, by omega⟩⟩

/-- A quotient by a negative number is never further from zero than what was divided. -/
theorem idiv_range (a b : Int) (hb : b < 0) : (0 ≤ a → -a ≤ a.fdiv b ∧ a.fdiv b ≤ 0) ∧ (a ≤ 0 → 0 ≤ a.fdiv b ∧ a.fdiv b ≤ -a) := by
  have e : a.fdiv b = (-a).fdiv (-b) := by rw [Int.neg_fdiv_neg]
  have := idiv_facts (-a) (-b) (by omega)
  rw [e]
  by_cases ha : -a < 0
  · have := this.2.2.2 ha; exact ⟨fun _ => by omega, fun _ => by omega⟩
  · have := this.2.2.1 (by omega); exact ⟨fun _ => by omega, fun _ => by omega⟩

/-- A remainder by a negative number has the sign of what was divided, and is never further from zero. -/
theorem rem_range (a b : Int) (hb : b < 0) : (0 ≤ a → 0 ≤ a.tmod b ∧ a.tmod b ≤ a) ∧ (a ≤ 0 → a ≤ a.tmod b ∧ a.tmod b ≤ 0) := by
  have e : a.tmod b = a.tmod (-b) := by rw [Int.tmod_neg]
  have := rem_facts a (-b) (by omega)
  rw [e]
  exact ⟨fun ha => by have := this.2.2.1 ha; omega, fun ha => by have := this.2.2.2 ha; omega⟩

/-- What is left over counts at least once beside the quotient. -/
theorem idiv_rem_sum (a b : Int) (ha : 0 ≤ a) (hb : 0 < b) : a.fdiv b + a.tmod b ≤ a := by
  have h := (rem_facts a b hb).2.2.1 ha
  have q := ((idiv_facts a b hb).2.2.1 ha).1
  have := Int.mul_le_mul_of_nonneg_right (by omega : 1 ≤ b) q
  rw [Int.one_mul] at this
  omega

grind_pattern idiv_rem_sum => a.fdiv b, a.tmod b
grind_pattern idiv_facts => a.fdiv b
grind_pattern rem_facts => a.tmod b
grind_pattern idiv_range => a.fdiv b
grind_pattern rem_range => a.tmod b

attribute [grind =] Int.min_eq_left Int.min_eq_right Int.max_eq_left Int.max_eq_right

@[grind =] theorem sum_push (a : Array Int) (x : Int) : (a.push x).sum = a.sum + x := by
  simp [Array.sum_push]
@[grind ←] theorem Ints.empty : Ints #[] := by simp [Ints]
@[grind =] theorem Ints.list : Ints (List.toArray (x :: l)) ↔ IsInt x ∧ Ints l.toArray := by simp [Ints]
@[grind =] theorem Ints.push : Ints (a.push x) ↔ Ints a ∧ IsInt x := by
  simp [Ints, Array.mem_push, or_imp, forall_and, and_comm]
theorem Ints.get (h : Ints a) (i : Nat) (hi : i < a.size) : IsInt a[i] := h _ (Array.getElem_mem hi)
grind_pattern Ints.get => Ints a, a[i]
@[grind ←] theorem Ints.set (h : Ints a) (x : Int) (hx : IsInt x) (i : Nat) (hi : i < a.size) :
    Ints (a.set i x hi) := by
  intro y hy
  rcases Array.mem_or_eq_of_mem_set hy with m | rfl
  · exact h _ m
  · exact hx

/-! ## The proof search -/
open Lean Elab Tactic Meta

/-- The rule for each operation. -/
def ruleFor : Name → Option Name
  | ``add => ``Proven.add | ``sub => ``Proven.sub | ``mul => ``Proven.mul
  | ``idiv => ``Proven.idiv | ``rem => ``Proven.rem
  | ``length => ``Proven.length | ``get => ``Proven.get | ``set => ``Proven.set
  | ``loop => ``Proven.loop | ``loopRet => ``Proven.loopRet
  | ``Bind.bind => ``Proven.bind | ``Pure.pure => ``Proven.pure | ``ite => ``Proven.ite
  | _ => none

/-- One step through a run: introduce what the goal shows, or use the rule of its next operation. -/
elab "js_step" : tactic => liftMetaTactic fun g => do
  let target := (← instantiateMVars (← g.getType)).consumeMData.headBeta
  if target.isForall || target.isLet then return [(← g.intro1).2]
  let g ← g.replaceTargetDefEq target
  if target.isAppOfArity ``Proven 3 then
    let run := target.appFn!.appArg!.consumeMData.headBeta
    if run.isLet then return [← g.replaceTargetDefEq (mkApp2 (mkApp target.appFn!.appFn!.appFn! (target.getArg! 0)) (run.letBody!.instantiate1 run.letValue!) target.appArg!)]
    if let some rule := run.getAppFn.constName?.bind ruleFor then
      return ← g.apply (← mkConstWithFreshMVarLevels rule)
    let run' ← whnfCore run
    if run' != run then
      return [← g.replaceTargetDefEq (mkApp2 (mkApp target.appFn!.appFn!.appFn! (target.getArg! 0)) run' target.appArg!)]
  let target' ← Core.betaReduce target
  let simple ← whnfCore target'
  if simple == target then throwError "no step"
  return [← g.replaceTargetDefEq simple]

/-- Close every goal, or report the place it comes from and leave a gap that the axiom check sees. -/
elab "js_close" : tactic => do
  for g in ← getUnsolvedGoals do
    let target ← instantiateMVars (← g.getType)
    let place := match target.consumeMData.getAppFnArgs with
      | (``At, #[kind, n, _]) => s!"{kind.constName!.getString!} {(n.nat?.orElse fun _ => n.rawNatLit?).getD 0}"
      | _ => "other 0"
    setGoals [g]
    let saved ← saveState
    let closed ← tryCatchRuntimeEx
      (do evalTactic (← `(tactic| (try dsimp only [At]) <;> grind)); return true)
      (fun _ => return false)
    unless closed do
      saved.restore
      logError m!"unproven {(← Term.getDeclName?).getD .anonymous} {place}\n{g}"
      g.admit
  setGoals []

macro "js_prove" : tactic => `(tactic| ((repeat' js_step); js_close))

end Js
