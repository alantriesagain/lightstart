import Lean

/-! JavaScript's whole numbers, strings, arrays and objects, the runs that use them, and the rules that prove them. -/
namespace Js

/-- Why a run has no value. `thrown` is a `throw` of the source, and `memory` an array or string larger than JavaScript holds. -/
inductive Stop
  | inexact | outside | zero | unmet | endless | thrown | memory
  deriving Repr, DecidableEq, Inhabited

/-- A run of JavaScript: a value, or what stopped it. -/
abbrev Run := Except Stop

/-- A whole number JavaScript represents exactly: within `Number.MAX_SAFE_INTEGER` of zero. -/
@[grind] def IsInt (z : Int) : Prop := -9007199254740991 ≤ z ∧ z ≤ 9007199254740991

instance (z : Int) : Decidable (IsInt z) := by unfold IsInt; infer_instance

/-! ## What a type says about its values -/

/-- Every item of `a` satisfies `P`. -/
def All (P : α → Prop) (a : Array α) : Prop := ∀ x ∈ a, P x
@[grind] def Whatever (_ : α) : Prop := True
/-- A 16-bit unit of a string. -/
@[grind] def IsUnit (z : Int) : Prop := 0 ≤ z ∧ z < 65536
/-- A string, as its 16-bit units. -/
abbrev Str := Array Int
@[grind] def OneOf (values : List α) (x : α) : Prop := x ∈ values

/-- A value that may be `null` or `undefined`. -/
inductive Maybe (α : Type)
  | value (a : α) | null | undefined
  deriving Repr, DecidableEq, Inhabited

@[grind] def Maybe.here : Maybe α → Bool
  | .value _ => true | _ => false
@[grind] def Maybe.val [Inhabited α] : Maybe α → α
  | .value a => a | _ => default
theorem Maybe.eta [Inhabited α] (x : Maybe α) : x = .value x.val ∨ x = .null ∨ x = .undefined := by
  cases x <;> simp [Maybe.val]
grind_pattern Maybe.eta => x.val
theorem Maybe.cases' (x : Maybe α) : (x.here = true ∧ x ≠ .null ∧ x ≠ .undefined) ∨ x = .null ∨ x = .undefined := by
  cases x <;> simp [Maybe.here]
grind_pattern Maybe.cases' => x.here
/-- A value of `T | null`, `T | undefined` or both. -/
@[grind] def Maybe.Is [Inhabited α] (null undefined : Bool) (P : α → Prop) (x : Maybe α) : Prop :=
  (x = .null → null = true) ∧ (x = .undefined → undefined = true) ∧ (x.here = true → P x.val)

@[grind =] theorem Maybe.here_value (a : α) : (Maybe.value a).here = true := rfl
@[grind] def Maybe.map (f : α → β) : Maybe α → Maybe β
  | .value a => .value (f a) | .null => .null | .undefined => .undefined
/-- Whether two values that may be missing are the same, given how to compare the ones that are there. -/
@[grind] def Maybe.Same (same : α → α → Prop) : Maybe α → Maybe α → Prop
  | .value a, .value b => same a b | .null, .null => True | .undefined, .undefined => True | _, _ => False

/-- Lets a definition test what no program could compute; a run that is only reasoned about may. -/
noncomputable instance (priority := low) anyDecidable (p : Prop) : Decidable p := Classical.propDecidable p
instance [DecidableEq α] (values : List α) (x : α) : Decidable (OneOf values x) := by unfold OneOf; infer_instance
instance (P : α → Prop) [DecidablePred P] (a : Array α) : Decidable (All P a) := by unfold All; infer_instance

/-! ## Strings and arrays -/

@[grind] def IsText (s : Str) : Prop := All IsUnit s

/-- Where a slice starts or ends in `n` items: a negative index counts from the end. -/
@[grind] def bound (n : Nat) (i : Int) : Nat := if i < 0 then (n + i).toNat else min i.toNat n
/-- `a.slice(i, j)` -/
@[grind] def slice (a : Array α) (i j : Int) : Array α := a.extract (bound a.size i) (bound a.size j)
/-- `s.substring(i, j)` -/
@[grind] def substring (s : Str) (i j : Int) : Str :=
  s.extract (min (min i.toNat s.size) (min j.toNat s.size)) (max (min i.toNat s.size) (min j.toNat s.size))
/-- `a[i]`, where the code allows it to be undefined. -/
@[grind] def peek [Inhabited α] (a : Array α) (i : Int) : Maybe α :=
  if 0 ≤ i ∧ i < a.size then .value a[i.toNat]! else .undefined
@[grind] def peekIn [Inhabited α] (a : Array (Maybe α)) (i : Int) : Maybe α :=
  if 0 ≤ i ∧ i < a.size then a[i.toNat]! else .undefined
@[grind] def peekLetter (s : Str) (i : Int) : Maybe Str :=
  if 0 ≤ i ∧ i < s.size then .value #[s[i.toNat]!] else .undefined
/-- The index `a.at(i)` reads. -/
@[grind] def fromEnd (a : Array α) (i : Int) : Int := if i < 0 then i + a.size else i

def starts (s p : Str) : Bool := decide (p.size ≤ s.size ∧ s.extract 0 p.size = p)
def ends (s p : Str) : Bool := decide (p.size ≤ s.size ∧ s.extract (s.size - p.size) s.size = p)
@[grind =] theorem starts_iff (s p : Str) : (starts s p = true) = (p.size ≤ s.size ∧ s.extract 0 p.size = p) := by simp [starts]
@[grind =] theorem ends_iff (s p : Str) : (ends s p = true) = (p.size ≤ s.size ∧ s.extract (s.size - p.size) s.size = p) := by simp [ends]

/-- `s.indexOf(p)` -/
def position (s p : Str) : Int :=
  match (List.range (s.size + 1)).find? fun i => decide (i + p.size ≤ s.size ∧ s.extract i (i + p.size) = p) with
  | .some i => i | .none => -1
/-- `s.lastIndexOf(p)` -/
def lastPosition (s p : Str) : Int :=
  match (List.range (s.size + 1)).reverse.find? fun i => decide (i + p.size ≤ s.size ∧ s.extract i (i + p.size) = p) with
  | .some i => i | .none => -1
theorem position_facts (s p : Str) : position s p = -1 ∨
    (0 ≤ position s p ∧ position s p + p.size ≤ s.size ∧ s.extract (position s p).toNat ((position s p).toNat + p.size) = p) := by
  unfold position; split
  · next h => have := List.find?_some h; simp only [decide_eq_true_eq] at this; right; exact ⟨by omega, by omega, this.2⟩
  · exact .inl rfl
theorem lastPosition_facts (s p : Str) : lastPosition s p = -1 ∨
    (0 ≤ lastPosition s p ∧ lastPosition s p + p.size ≤ s.size ∧ s.extract (lastPosition s p).toNat ((lastPosition s p).toNat + p.size) = p) := by
  unfold lastPosition; split
  · next h => have := List.find?_some h; simp only [decide_eq_true_eq] at this; right; exact ⟨by omega, by omega, this.2⟩
  · exact .inl rfl
theorem position_none (s p : Str) (h : position s p = -1) (i : Nat) (hi : i + p.size ≤ s.size) : s.extract i (i + p.size) ≠ p := by
  unfold position at h; split at h
  · omega
  · next n => have := List.find?_eq_none.mp n i (List.mem_range.mpr (by omega)); simp only [decide_eq_true_eq] at this; exact fun e => this ⟨hi, e⟩
grind_pattern position_facts => position s p
grind_pattern lastPosition_facts => lastPosition s p

/-- `a.find(p)` -/
def find [Inhabited α] (p : α → Bool) (a : Array α) : Maybe α :=
  match a.find? p with | .some x => .value x | .none => .undefined
/-- `a.findIndex(p)` -/
def findIndex (p : α → Bool) (a : Array α) : Int :=
  match a.findIdx? p with | .some i => i | .none => -1
theorem find_facts [Inhabited α] (p : α → Bool) (a : Array α) :
    (find p a = .undefined ∧ ∀ x ∈ a, ¬p x = true) ∨ (find p a = .value (find p a).val ∧ p (find p a).val = true ∧ (find p a).val ∈ a) := by
  unfold find; split
  · next h => right; exact ⟨rfl, by simpa [Maybe.val] using Array.find?_some h, by simpa [Maybe.val] using Array.mem_of_find?_eq_some h⟩
  · next h => left; exact ⟨rfl, by simpa using h⟩
theorem findIndex_facts [Inhabited α] (p : α → Bool) (a : Array α) :
    findIndex p a = -1 ∨ (0 ≤ findIndex p a ∧ findIndex p a < a.size ∧ p a[(findIndex p a).toNat]! = true) := by
  unfold findIndex; split
  · next i h =>
    right
    have ⟨hi, e, _⟩ := Array.findIdx?_eq_some_iff_getElem.mp h
    exact ⟨by omega, by omega, by simpa [hi] using e⟩
  · exact .inl rfl
grind_pattern find_facts => find p a
grind_pattern findIndex_facts => findIndex p a

/-- A whole number as JavaScript writes it. -/
def showInt (z : Int) : Str := ((toString z).toList.map fun c => ((c.toNat % 65536 : Nat) : Int)).toArray
/-- A function from text to text that a proof knows nothing about. -/
opaque hiddenText (which : Nat) (s : Str) : {r : Str // IsText r} := ⟨#[], by simp [IsText, All]⟩
/-- A test of text that a proof knows nothing about. -/
opaque hiddenTest (which : Nat) (s : Str) : Bool

/-! ## Numbers of 32 bits -/

/-- The 32-bit number JavaScript makes of `z`. -/
def low (z : Int) : BitVec 32 := BitVec.ofInt 32 z
/-- `Math.floor(a / b)`, under a name of its own: Lean's own simplifier rewrites `fdiv` into a form the facts below no longer match. -/
def quot (a b : Int) : Int := a.fdiv b
/-- `a % b`, under a name of its own for the same reason. -/
def left (a b : Int) : Int := a.tmod b
def bitAnd (a b : Int) : Int := (low a &&& low b).toInt
def bitOr (a b : Int) : Int := (low a ||| low b).toInt
def bitXor (a b : Int) : Int := (low a ^^^ low b).toInt
def shiftLeft (a b : Int) : Int := (low a <<< (b.emod 32).toNat).toInt
def shiftRight (a b : Int) : Int := (low a).toInt.fdiv (2 ^ (b.emod 32).toNat)
def shiftRightZero (a b : Int) : Int := ((low a).toNat >>> (b.emod 32).toNat : Nat)
def imul (a b : Int) : Int := (low a * low b).toInt
@[grind] def Is32 (z : Int) : Prop := -2147483648 ≤ z ∧ z ≤ 2147483647
theorem is32 (b : BitVec 32) : Is32 b.toInt := by
  have := b.toInt_lt; have := b.le_toInt; unfold Is32; omega
theorem bitAnd_range (a b : Int) : Is32 (bitAnd a b) := is32 _
theorem bitOr_range (a b : Int) : Is32 (bitOr a b) := is32 _
theorem bitXor_range (a b : Int) : Is32 (bitXor a b) := is32 _
theorem shiftLeft_range (a b : Int) : Is32 (shiftLeft a b) := is32 _
theorem imul_range (a b : Int) : Is32 (imul a b) := is32 _
theorem low_same (a : Int) (h : Is32 a) : (low a).toInt = a := by
  unfold low Is32 at *; rw [BitVec.toInt_ofInt]; exact Int.bmod_eq_of_le (by omega) (by omega)
/-- `a | 0` keeps a number that has 32 bits. -/
theorem bitOr_zero (a : Int) (h : Is32 a) : bitOr a 0 = a := by
  have : low a ||| low 0 = low a := by simp [low]
  unfold bitOr; rw [this]; exact low_same a h
/-- `a >> n` divides by a power of two, rounding down. -/
theorem shiftRight_same (a b : Int) (h : Is32 a) : shiftRight a b = quot a (2 ^ (b.emod 32).toNat) := by
  unfold shiftRight; rw [low_same a h]; rfl
theorem shiftRight_one (a : Int) (h : Is32 a) : shiftRight a 1 = quot a 2 := shiftRight_same a 1 h
theorem shiftRight_range (a b : Int) : Is32 (shiftRight a b) := by
  have r := is32 (low a)
  unfold shiftRight
  generalize (low a).toInt = z at r
  have p : (0 : Int) < 2 ^ (b.emod 32).toNat := Int.pow_pos (by omega)
  generalize (2 : Int) ^ (b.emod 32).toNat = d at p
  unfold Is32 at *
  rw [Int.fdiv_eq_ediv_of_nonneg _ (by omega)]
  by_cases hz : 0 ≤ z
  · have := Int.ediv_nonneg hz (by omega : 0 ≤ d); have := Int.ediv_le_self d hz; omega
  · have := Int.ediv_neg_of_neg_of_pos (by omega : z < 0) p
    have m := Int.mul_ediv_add_emod z d
    have e := Int.emod_nonneg z (by omega : d ≠ 0)
    have l := Int.emod_lt_of_pos z p
    have : (d - 1) * (z / d) ≤ (d - 1) * -1 := Int.mul_le_mul_of_nonneg_left (by omega) (by omega)
    rw [Int.sub_mul] at this
    generalize d * (z / d) = q at *
    omega
theorem shiftRightZero_range (a b : Int) : 0 ≤ shiftRightZero a b ∧ shiftRightZero a b < 4294967296 := by
  unfold shiftRightZero
  have := (low a).isLt
  have : (low a).toNat >>> (b.emod 32).toNat ≤ (low a).toNat := Nat.shiftRight_le _ _
  generalize (low a).toNat >>> (b.emod 32).toNat = z at *
  omega
/-- `a >>> 0` keeps a number that is not negative and has 32 bits. -/
theorem shiftRightZero_zero (a : Int) (h : 0 ≤ a ∧ a < 4294967296) : shiftRightZero a 0 = a := by
  have e : ((0 : Int).emod 32).toNat = 0 := rfl
  unfold shiftRightZero low; rw [e]; simp; omega
grind_pattern bitAnd_range => bitAnd a b
grind_pattern bitOr_range => bitOr a b
grind_pattern bitXor_range => bitXor a b
grind_pattern shiftLeft_range => shiftLeft a b
grind_pattern shiftRight_range => shiftRight a b
grind_pattern imul_range => imul a b
grind_pattern bitOr_zero => bitOr a 0
grind_pattern shiftRight_one => shiftRight a 1
grind_pattern shiftRightZero_range => shiftRightZero a b
grind_pattern shiftRightZero_zero => shiftRightZero a 0

/-! ## Values of an unknown type -/

/-- An unknown value. What an array or object holds is not known, only that it is one. -/
inductive Any
  | undefined | null | bool (b : Bool) | whole (z : Int) | number (which : Nat) | text (s : Str)
  | array (which : Nat) | object (which : Nat) | function (which : Nat)
  deriving Repr, DecidableEq, Inhabited
namespace Any
@[grind] def isText : Any → Bool | .text _ => true | _ => false
@[grind] def isBool : Any → Bool | .bool _ => true | _ => false
@[grind] def isWhole : Any → Bool | .whole _ => true | _ => false
@[grind] def isNumber : Any → Bool | .whole _ => true | .number _ => true | _ => false
@[grind] def isArray : Any → Bool | .array _ => true | _ => false
@[grind] def isFunction : Any → Bool | .function _ => true | _ => false
/-- Whether `if (x)` goes in. The number 0 stands for one that is not a number. -/
@[grind] def isTrue : Any → Bool
  | .undefined => false | .null => false | .bool b => b | .whole z => z ≠ 0 | .number n => n ≠ 0 | .text s => s ≠ #[] | _ => true
@[grind] def isObject : Any → Bool | .null => true | .array _ => true | .object _ => true | _ => false
@[grind] def textOf : Any → Str | .text s => s | _ => #[]
@[grind] def boolOf : Any → Bool | .bool b => b | _ => false
@[grind] def wholeOf : Any → Int | .whole z => z | _ => 0
@[grind] def Is : Any → Prop | .text s => IsText s | .whole z => IsInt z | _ => True
theorem text_eta (x : Any) (h : x.isText = true) : x = .text x.textOf := by cases x <;> simp_all [isText, textOf]
theorem whole_eta (x : Any) (h : x.isWhole = true) : x = .whole x.wholeOf := by cases x <;> simp_all [isWhole, wholeOf]
theorem bool_eta (x : Any) (h : x.isBool = true) : x = .bool x.boolOf := by cases x <;> simp_all [isBool, boolOf]
grind_pattern text_eta => x.isText
grind_pattern whole_eta => x.isWhole
grind_pattern bool_eta => x.isBool
end Any
@[grind] def Maybe.toAny (f : α → Any) : Maybe α → Any
  | .value a => f a | .null => .null | .undefined => .undefined

/-! ## Objects with any keys -/

/-- An object with any keys, each with one value. -/
structure Table (α : Type) where
  entries : List (Str × α)
  deriving Repr, Inhabited
/-- The names every object has without being given them. -/
def Inherited (k : Str) : Prop := k ∈ ([#[99, 111, 110, 115, 116, 114, 117, 99, 116, 111, 114],
    #[95, 95, 100, 101, 102, 105, 110, 101, 71, 101, 116, 116, 101, 114, 95, 95],
    #[95, 95, 100, 101, 102, 105, 110, 101, 83, 101, 116, 116, 101, 114, 95, 95],
    #[104, 97, 115, 79, 119, 110, 80, 114, 111, 112, 101, 114, 116, 121],
    #[95, 95, 108, 111, 111, 107, 117, 112, 71, 101, 116, 116, 101, 114, 95, 95],
    #[95, 95, 108, 111, 111, 107, 117, 112, 83, 101, 116, 116, 101, 114, 95, 95],
    #[105, 115, 80, 114, 111, 116, 111, 116, 121, 112, 101, 79, 102],
    #[112, 114, 111, 112, 101, 114, 116, 121, 73, 115, 69, 110, 117, 109, 101, 114, 97, 98, 108, 101],
    #[116, 111, 83, 116, 114, 105, 110, 103],
    #[118, 97, 108, 117, 101, 79, 102],
    #[95, 95, 112, 114, 111, 116, 111, 95, 95],
    #[116, 111, 76, 111, 99, 97, 108, 101, 83, 116, 114, 105, 110, 103]] : List Str)
instance (k : Str) : Decidable (Inherited k) := by unfold Inherited; infer_instance
namespace Table
def empty : Table α := ⟨[]⟩
def find (t : Table α) (k : Str) : Option α := (t.entries.find? fun e => e.1 = k).map (·.2)
def has (t : Table α) (k : Str) : Bool := (t.find k).isSome
def get (t : Table α) (k : Str) : Maybe α := match t.find k with | .some a => .value a | .none => .undefined
def getIn (t : Table (Maybe α)) (k : Str) : Maybe α := match t.find k with | .some a => a | .none => .undefined
def getAny (t : Table Any) (k : Str) : Any := match t.find k with | .some a => a | .none => .undefined
def put (t : Table α) (k : Str) (a : α) : Table α := ⟨(k, a) :: t.entries.filter fun e => e.1 ≠ k⟩
def map (f : α → β) (t : Table α) : Table β := ⟨t.entries.map fun e => (e.1, f e.2)⟩
/-- Every value of `t` satisfies `P`. -/
def Is (P : α → Prop) (t : Table α) : Prop := ∀ k a, t.find k = .some a → P a
/-- Two objects that give the same for every key. -/
@[grind] def Same (a b : Table α) : Prop := ∀ k, a.find k = b.find k
@[grind =] theorem find_empty (k : Str) : (empty : Table α).find k = .none := rfl
@[grind =] theorem find_put (t : Table α) (k k' : Str) (a : α) : (t.put k a).find k' = if k' = k then .some a else t.find k' := by
  unfold find put
  by_cases h : k = k'
  · subst h; simp
  · have h' : ¬k' = k := fun e => h e.symm
    simp only [List.find?_cons, h, decide_false, h', ite_false, List.find?_filter]
    congr 2; funext e
    by_cases x : e.1 = k' <;> simp [x, h']
@[grind =] theorem has_eq (t : Table α) (k : Str) : t.has k = (t.find k).isSome := rfl
@[grind =] theorem get_eq (t : Table α) (k : Str) : t.get k = match t.find k with | .some a => .value a | .none => .undefined := rfl
@[grind =] theorem getIn_eq (t : Table (Maybe α)) (k : Str) : t.getIn k = match t.find k with | .some a => a | .none => .undefined := rfl
@[grind =] theorem getAny_eq (t : Table Any) (k : Str) : t.getAny k = match t.find k with | .some a => a | .none => .undefined := rfl
theorem Is.find {t : Table α} (h : Is P t) (e : t.find k = .some a) : P a := h k a e
grind_pattern Is.find => Is P t, t.find k, Option.some a
@[grind ←] theorem Is.empty {P : α → Prop} : Is P (Table.empty : Table α) := by intro k a h; simp [find_empty] at h
@[grind ←] theorem Is.put {t : Table α} {P : α → Prop} (h : Is P t) (ha : P a) : Is P (t.put k a) := by
  intro k' b e; rw [find_put] at e; split at e
  · cases e; exact ha
  · exact h k' b e
end Table

/-! ## Operations that need something to be true -/

/-- What a goal is for, and its place in the source. -/
inductive Goal
  | exact | inside | zero | present | cast | inherited | each | thrown | allowed | start | turn | ends | result | claim
  deriving Repr
def At (_ : Goal) (_ : Nat) (p : Prop) : Prop := p
/-- One fact about a loop, with its number, so that each is proven and reported by itself. -/
@[grind] def Fact (_ : Nat) (p : Prop) : Prop := p

/-- Where the code goes on only if `p` holds: a value that is there, a key no object inherits. -/
def need (_goal : Goal) (_at : Nat) (p : Prop) [Decidable p] : Run Unit := if p then pure () else throw .unmet
/-- Whether a run throws. -/
def caught : Run α → Run Bool
  | .ok _ => .ok false | .error .thrown => .ok true | .error e => .error e
/-- `throw` -/
def throw_ (_at : Nat) : Run α := .error .thrown
/-- Where a loop with no end would go on. -/
def unreachable : Run α := .error .endless
/-- A call of a function that allows only the inputs in `allowed`. -/
def call (_at : Nat) (_allowed : Prop) (run : Run α) : Run α := run

/-! ## Operations. The first argument is the place in the source, kept for the report. -/

def exact (z : Int) : Run Int := if IsInt z then pure z else throw .inexact
def add (_at : Nat) (a b : Int) : Run Int := exact (a + b)
def sub (_at : Nat) (a b : Int) : Run Int := exact (a - b)
def mul (_at : Nat) (a b : Int) : Run Int := exact (a * b)
/-- `Math.floor(a / b)` -/
def idiv (_at : Nat) (a b : Int) : Run Int := if b = 0 then throw .zero else exact (quot a b)
/-- `Math.ceil(a / b)` -/
def ceil (_at : Nat) (a b : Int) : Run Int := if b = 0 then throw .zero else exact (-(quot (-a) b))
/-- `Math.trunc(a / b)` -/
def trunc (_at : Nat) (a b : Int) : Run Int := if b = 0 then throw .zero else exact (a.tdiv b)
/-- `a % b`, with the sign of `a`. -/
def rem (_at : Nat) (a b : Int) : Run Int := if b = 0 then throw .zero else pure (left a b)
/-- `a.length` -/
def length (a : Array α) : Run Int := if (a.size : Int) < 4294967296 then pure a.size else throw .memory
/-- `a[i]`, where the code needs an item. -/
def get [Inhabited α] (_at : Nat) (a : Array α) (i : Int) : Run α :=
  if 0 ≤ i ∧ i < a.size then pure a[i.toNat]! else throw .outside
/-- `a[i] = x`, for an item the array has. -/
def set (_at : Nat) (a : Array α) (i : Int) (x : α) : Run (Array α) :=
  if h : 0 ≤ i ∧ i < a.size then pure (a.set i.toNat x (by omega)) else throw .outside

/-- How a turn that may return ends. -/
inductive Step (ρ σ : Type)
  | ret (value : ρ) | stop (state : σ) | next (state : σ)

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
    | .stop s => pure (.next s)
    | .next s => go left (k + 1) s

/-- The state after a loop that may stop early but never returns. -/
@[grind] def Step.state : Step ρ σ → σ → σ
  | .ret _, s => s | .stop s, _ => s | .next s, _ => s

/-- Turns for as long as `test` answers true. `measure` says how many can be left; a loop that takes more has no value. -/
def whileLoop (_at _where : Nat) (measure : σ → Int) (_inv : Nat → σ → Prop) (test : σ → Run Bool)
    (body : Nat → σ → Run (Step ρ σ)) (s : σ) : Run (Step ρ σ) :=
  go (measure s).toNat 0 s
where
  go : Nat → Nat → σ → Run (Step ρ σ)
  | left, k, s => do
    if ← test s then
      match ← body k s with
      | .ret r => pure (.ret r)
      | .stop s => pure (.next s)
      | .next s =>
        match left with
        | 0 => throw .endless
        | left + 1 => go left (k + 1) s
    else pure (.next s)

/-- The turns of `for (let i = lo; i < hi; i++)`. -/
@[grind] def turns (lo hi : Int) : Nat := (hi - lo).toNat

/-! ## Rules -/

/-- What every proof states: the run ends, is safe, and its result satisfies `rule`; where it throws, `T` holds. -/
def Proven (T : Prop) (run : Run α) (rule : α → Prop) : Prop :=
  match run with
  | .ok a => rule a | .error .thrown => T | .error .memory => True | .error _ => False

theorem Proven.pure {Q : α → Prop} (h : Q a) : Proven T (pure a) Q := h

theorem Proven.bind {x : Run α} {f : α → Run β} {Q : β → Prop}
    (h : Proven T x fun a => Proven T (f a) Q) : Proven T (x >>= f) Q := by
  cases x with
  | ok a => exact h
  | error e => cases e <;> exact h

theorem Proven.ite {c : Prop} [Decidable c] {x y : Run α} {Q : α → Prop}
    (h : c → Proven T x Q) (h' : ¬c → Proven T y Q) : Proven T (if c then x else y) Q := by
  split
  · exact h ‹_›
  · exact h' ‹_›

theorem Proven.throw_ {Q : α → Prop} (h : At .thrown n T) : Proven T (throw_ n) Q := h
theorem Proven.unreachable {Q : α → Prop} (h : At .ends 0 False) : Proven T unreachable Q := h
theorem Proven.call {run : Run α} {Q : α → Prop} (h : At .allowed n p) (q : p → Proven T run Q) :
    Proven T (call n p run) Q := q h
theorem Proven.need {Q : Unit → Prop} [Decidable p] (h : At g n p) (q : p → Q ()) : Proven T (need g n p) Q := by
  have h : p := h
  unfold Js.need; rw [ite_eq_left h]; exact q h
theorem Proven.caught {run : Run α} {Q : Bool → Prop} (h : Proven (Q true) run fun _ => Q false) :
    Proven T (caught run) Q := by
  cases run with
  | ok a => exact h
  | error e => cases e <;> exact h
theorem Proven.let_ {v : β} {f : β → Run α} {Q : α → Prop} (h : ∀ x, x = v → Proven T (f x) Q) : Proven T (f v) Q := h v rfl
theorem Proven.exact {Q : Int → Prop} (h : IsInt z) (q : IsInt z → Q z) : Proven T (exact z) Q := by
  unfold Js.exact; rw [ite_eq_left h]; exact q h

theorem Proven.add {Q : Int → Prop} (h : At .exact n (IsInt (a + b))) (q : IsInt (a + b) → Q (a + b)) :
    Proven T (add n a b) Q := .exact h q
theorem Proven.sub {Q : Int → Prop} (h : At .exact n (IsInt (a - b))) (q : IsInt (a - b) → Q (a - b)) :
    Proven T (sub n a b) Q := .exact h q
theorem Proven.mul {Q : Int → Prop} (h : At .exact n (IsInt (a * b))) (q : IsInt (a * b) → Q (a * b)) :
    Proven T (mul n a b) Q := .exact h q
theorem Proven.length {a : Array α} {Q : Int → Prop}
    (q : (a.size : Int) < 4294967296 → Q a.size) : Proven T (length a) Q := by
  unfold Js.length; split
  · exact q ‹_›
  · trivial

theorem Proven.idiv {Q : Int → Prop} (z : At .zero n (b ≠ 0)) (h : b ≠ 0 → At .exact n (IsInt (quot a b)))
    (q : b ≠ 0 → IsInt (quot a b) → Q (quot a b)) : Proven T (idiv n a b) Q := by
  have z : b ≠ 0 := z
  unfold Js.idiv; rw [ite_eq_right z]; exact .exact (h z) (q z)

theorem Proven.ceil {Q : Int → Prop} (z : At .zero n (b ≠ 0)) (h : b ≠ 0 → At .exact n (IsInt (-(quot (-a) b))))
    (q : b ≠ 0 → IsInt (-(quot (-a) b)) → Q (-(quot (-a) b))) : Proven T (ceil n a b) Q := by
  have z : b ≠ 0 := z
  unfold Js.ceil; rw [ite_eq_right z]; exact .exact (h z) (q z)

theorem Proven.trunc {Q : Int → Prop} (z : At .zero n (b ≠ 0)) (h : b ≠ 0 → At .exact n (IsInt (a.tdiv b)))
    (q : b ≠ 0 → IsInt (a.tdiv b) → Q (a.tdiv b)) : Proven T (trunc n a b) Q := by
  have z : b ≠ 0 := z
  unfold Js.trunc; rw [ite_eq_right z]; exact .exact (h z) (q z)

theorem Proven.rem {Q : Int → Prop} (z : At .zero n (b ≠ 0)) (q : b ≠ 0 → Q (left a b)) :
    Proven T (rem n a b) Q := by
  have z : b ≠ 0 := z
  unfold Js.rem; rw [ite_eq_right z]; exact q z

theorem Proven.get [Inhabited α] {a : Array α} {i : Int} {Q : α → Prop} (h : At .inside n (0 ≤ i ∧ i < a.size))
    (q : 0 ≤ i ∧ i < a.size → Q a[i.toNat]!) : Proven T (get n a i) Q := by
  have h : 0 ≤ i ∧ i < a.size := h
  unfold Js.get; rw [ite_eq_left h]; exact q h

theorem Proven.set {a : Array α} {i : Int} {Q : Array α → Prop} (h : At .inside n (0 ≤ i ∧ i < a.size))
    (q : (h : 0 ≤ i ∧ i < a.size) → Q (a.set i.toNat x (by omega))) : Proven T (set n a i x) Q := by
  have h : 0 ≤ i ∧ i < a.size := h
  unfold Js.set; rw [dite_eq_left h]; exact q h

theorem Proven.weaken {run : Run α} {P Q : α → Prop} (h : Proven T run P) (w : ∀ a, P a → Q a) : Proven T run Q := by
  cases run with
  | ok a => exact w a h
  | error e => cases e <;> exact h

theorem Proven.loop {inv : Nat → σ → Prop} {body : Nat → σ → Run σ} {Q : σ → Prop}
    (start : At .start at_ (inv 0 s))
    (turn : ∀ k s, k < n → inv k s → Proven T (body k s) fun s => At .turn at_ (inv (k + 1) s))
    (after : ∀ s, inv n s → Q s) : Proven T (loop at_ n inv body s) Q := by
  suffices ∀ left k s, k + left = n → inv k s → Proven T (loop.go body left k s) Q from
    this n 0 s (by omega) start
  intro left
  induction left with
  | zero => intro k s e h; exact after s (by simpa [← e] using h)
  | succ left ih =>
    intro k s e h
    exact .bind ((turn k s (by omega) h).weaken fun t q => ih (k + 1) t (by omega) q)

theorem Proven.loopRet {inv : Nat → σ → Prop} {body : Nat → σ → Run (Step ρ σ)} {Q : Step ρ σ → Prop}
    (start : At .start at_ (inv 0 s))
    (turn : ∀ k s, k < n → inv k s → Proven T (body k s) fun
      | .ret r => Q (.ret r)
      | .stop s => Q (.next s)
      | .next s => At .turn at_ (inv (k + 1) s))
    (after : ∀ s, inv n s → Q (.next s)) : Proven T (loopRet at_ n inv body s) Q := by
  suffices ∀ left k s, k + left = n → inv k s → Proven T (loopRet.go body left k s) Q from
    this n 0 s (by omega) start
  intro left
  induction left with
  | zero => intro k s e h; exact after s (by simpa [← e] using h)
  | succ left ih =>
    intro k s e h
    refine .bind ((turn k s (by omega) h).weaken fun t q => ?_)
    cases t with
    | ret r => exact q
    | stop t => exact q
    | next t => exact ih (k + 1) t (by omega) q

theorem Proven.whileLoop {inv : Nat → σ → Prop} {test : σ → Run Bool} {body : Nat → σ → Run (Step ρ σ)}
    {measure : σ → Int} {Q : Step ρ σ → Prop}
    (start : At .start at_ (inv 0 s))
    (turn : ∀ k s, inv k s → Proven T (test s) fun b =>
      (b = true → Proven T (body k s) fun
        | .ret r => Q (.ret r)
        | .stop s => Q (.next s)
        | .next s' => At .turn at_ (inv (k + 1) s') ∧ At .ends where_ (0 < measure s ∧ measure s' < measure s))
      ∧ (b = false → Q (.next s))) :
    Proven T (whileLoop at_ where_ measure inv test body s) Q := by
  suffices ∀ left k s, (measure s).toNat ≤ left → inv k s → Proven T (whileLoop.go test body left k s) Q from
    this _ 0 s (Nat.le_refl _) start
  intro left
  induction left with
  | zero =>
    intro k s e h
    unfold whileLoop.go
    refine .bind ((turn k s h).weaken fun b q => ?_)
    cases b with
    | false => exact q.2 rfl
    | true =>
      refine .bind ((q.1 rfl).weaken fun t q => ?_)
      cases t with
      | ret r => exact q
      | stop t => exact q
      | next t =>
        have m : 0 < measure s ∧ measure t < measure s := q.2
        exact absurd m.1 (by omega)
  | succ left ih =>
    intro k s e h
    unfold whileLoop.go
    refine .bind ((turn k s h).weaken fun b q => ?_)
    cases b with
    | false => exact q.2 rfl
    | true =>
      refine .bind ((q.1 rfl).weaken fun t q => ?_)
      cases t with
      | ret r => exact q
      | stop t => exact q
      | next t =>
        have m : 0 < measure s ∧ measure t < measure s := q.2
        exact ih (k + 1) t (by omega) q.1

attribute [irreducible] Proven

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

/-- `Math.trunc(a / b)` is never further from zero than `a`, and keeps its sign with a positive divisor. -/
theorem trunc_range (a b : Int) : -(max a (-a)) ≤ a.tdiv b ∧ a.tdiv b ≤ max a (-a) := by
  have h : (a.tdiv b).natAbs ≤ a.natAbs := by rw [Int.natAbs_tdiv]; exact Nat.div_le_self _ _
  omega
theorem trunc_floor (a b : Int) (ha : 0 ≤ a) (hb : 0 < b) : a.tdiv b = a.fdiv b := by
  rw [Int.tdiv_eq_ediv_of_nonneg ha, Int.fdiv_eq_ediv_of_nonneg a (by omega)]
grind_pattern trunc_range => a.tdiv b
grind_pattern trunc_floor => a.tdiv b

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

/-- What grind learns about each quotient. -/
theorem quot_facts (a b : Int) : b = 0
    ∨ (0 < b ∧ b * quot a b ≤ a ∧ a < b * quot a b + b ∧ (0 ≤ a → 0 ≤ quot a b ∧ quot a b ≤ a) ∧ (a < 0 → a ≤ quot a b ∧ quot a b < 0))
    ∨ (b < 0 ∧ (0 ≤ a → -a ≤ quot a b ∧ quot a b ≤ 0) ∧ (a ≤ 0 → 0 ≤ quot a b ∧ quot a b ≤ -a)) := by
  rcases Int.lt_trichotomy b 0 with h | h | h
  · exact .inr (.inr ⟨h, idiv_range a b h⟩)
  · exact .inl h
  · exact .inr (.inl ⟨h, idiv_facts a b h⟩)

/-- What grind learns about each remainder. -/
theorem left_facts (a b : Int) : (b = 0 ∧ left a b = a)
    ∨ (0 < b ∧ -b < left a b ∧ left a b < b ∧ (0 ≤ a → left a b = a % b ∧ 0 ≤ left a b ∧ left a b ≤ a) ∧ (a ≤ 0 → left a b = -((-a) % b) ∧ left a b ≤ 0 ∧ a ≤ left a b))
    ∨ (b < 0 ∧ (0 ≤ a → 0 ≤ left a b ∧ left a b ≤ a) ∧ (a ≤ 0 → a ≤ left a b ∧ left a b ≤ 0)) := by
  rcases Int.lt_trichotomy b 0 with h | h | h
  · exact .inr (.inr ⟨h, rem_range a b h⟩)
  · exact .inl ⟨h, by rw [h]; exact Int.tmod_zero a⟩
  · have f := rem_facts a b h
    refine .inr (.inl ⟨h, f.1, f.2.1, fun ha => ⟨Int.tmod_eq_emod_of_nonneg ha, (f.2.2.1 ha).1, (f.2.2.1 ha).2.1⟩, fun ha => ⟨?_, f.2.2.2 ha⟩⟩)
    have n : (-a).tmod b = -(a.tmod b) := Int.neg_tmod a b
    have e : (-a).tmod b = (-a) % b := Int.tmod_eq_emod_of_nonneg (by omega)
    show a.tmod b = _
    omega

/-- Quotient and remainder of one division, together. -/
theorem quot_left (a b : Int) (ha : 0 ≤ a) (hb : 0 < b) : b * quot a b + left a b = a ∧ quot a b + left a b ≤ a :=
  ⟨((rem_facts a b hb).2.2.1 ha).2.2, idiv_rem_sum a b ha hb⟩

grind_pattern quot_facts => quot a b
/-- Division by a number that is written out is one Lean decides by itself. -/
theorem quot_value (a b : Int) (h : 0 < b) : quot a b = a / b := Int.fdiv_eq_ediv_of_nonneg a (by omega)
grind_pattern quot_value => quot a b where
  is_value b
grind_pattern left_facts => left a b
grind_pattern quot_left => quot a b, left a b

attribute [grind =] Int.min_eq_left Int.min_eq_right Int.max_eq_left Int.max_eq_right

@[grind =] theorem sum_push (a : Array Int) (x : Int) : (a.push x).sum = a.sum + x := by
  simp [Array.sum_push]
theorem size_zero (a : Array α) : a.size ≠ 0 ∨ a = #[] := by
  by_cases h : a.size = 0
  · exact .inr (Array.size_eq_zero_iff.mp h)
  · exact .inl h
grind_pattern size_zero => a.size
@[grind ←] theorem All.empty : All P #[] := by simp [All]
@[grind =] theorem All.list : All P (List.toArray (x :: l)) ↔ P x ∧ All P l.toArray := by simp [All]
@[grind =] theorem All.push : All P (a.push x) ↔ All P a ∧ P x := by
  simp [All, Array.mem_push, or_imp, forall_and, and_comm]
@[grind =] theorem All.append : All P (a ++ b) ↔ All P a ∧ All P b := by
  simp [All, or_imp, forall_and]
theorem All.get (h : All P a) (i : Nat) (hi : i < a.size) : P a[i] := h _ (Array.getElem_mem hi)
grind_pattern All.get => All P a, a[i]
theorem All.get? {a : Array α} {P : α → Prop} {i : Nat} (h : All P a) (e : a[i]? = .some x) : P x := by
  obtain ⟨hi, rfl⟩ := Array.getElem?_eq_some_iff.mp e; exact h.get i hi
grind_pattern All.get? => All P a, a[i]?, Option.some x
@[grind ←] theorem All.set {a : Array α} {P : α → Prop} (h : All P a) (x : α) (hx : P x) (i : Nat) (hi : i < a.size) :
    All P (a.set i x hi) := by
  intro y hy
  rcases Array.mem_or_eq_of_mem_set hy with m | rfl
  · exact h _ m
  · exact hx

theorem All.fails [Inhabited α] (P : α → Prop) (a : Array α) : All P a ∨ ∃ i : Nat, i < a.size ∧ ¬P a[i]! := by
  by_cases h : All P a
  · exact .inl h
  · right; simp only [All, Classical.not_forall] at h
    obtain ⟨x, m, n⟩ := h
    obtain ⟨i, hi, rfl⟩ := Array.mem_iff_getElem.mp m
    exact ⟨i, hi, by simpa [hi] using n⟩
grind_pattern All.fails => All P a
@[grind =] theorem All.grow {a : Array α} {P : α → Prop} {k : Nat} (h : k < a.size) :
    All P (a.extract 0 (k + 1)) ↔ All P (a.extract 0 k) ∧ P a[k] := by
  have e : a.extract 0 (k + 1) = (a.extract 0 k).push a[k] := by
    simp [Array.push_extract_getElem h]
  rw [e, All.push]
@[grind =] theorem extract_whole {a : Array α} {n : Nat} (h : a.size ≤ n) : a.extract 0 n = a := by
  apply Array.extract_eq_self_of_le; exact h
@[grind =] theorem extract_none {a : Array α} : a.extract 0 0 = #[] := by simp

theorem All.extract {a : Array α} {P : α → Prop} (h : All P a) (i j : Nat) : All P (a.extract i j) := by
  intro x m; obtain ⟨k, hk, rfl⟩ := Array.mem_iff_getElem.mp m; simp only [Array.getElem_extract]; exact h _ (Array.getElem_mem _)
grind_pattern All.extract => All P a, a.extract i j
theorem All.mem {a : Array α} {P : α → Prop} (h : All P a) (m : x ∈ a) : P x := h x m
grind_pattern All.mem => All P a, x ∈ a
theorem All.filter {a : Array α} {P : α → Prop} (h : All P a) (p : α → Bool) : All P (a.filter p) := by
  intro x m; exact h x (Array.mem_filter.mp m).1
theorem All.filtered (a : Array α) (p : α → Bool) : All (fun x => p x = true) (a.filter p) := by
  intro x m; exact (Array.mem_filter.mp m).2
grind_pattern All.filter => All P a, a.filter p
grind_pattern All.filtered => a.filter p
@[grind =] theorem All.map {a : Array α} (f : α → β) (P : β → Prop) : All P (a.map f) ↔ All (fun x => P (f x)) a := by
  simp [All]
theorem All.weaken {a : Array α} {P Q : α → Prop} (h : All P a) (w : ∀ x, x ∈ a → P x → Q x) : All Q a := fun x m => w x m (h x m)
theorem showInt_text (z : Int) : IsText (showInt z) := by
  intro x m; simp only [showInt, List.mem_toArray, List.mem_map] at m
  obtain ⟨c, _, rfl⟩ := m; unfold IsUnit; omega
grind_pattern showInt_text => showInt z
theorem hiddenText_text (n : Nat) (s : Str) : IsText (hiddenText n s).val := (hiddenText n s).property
grind_pattern hiddenText_text => (hiddenText n s).val

/-- Every turn before turn `k` satisfied `P`, as when the loop goes on only if a test is false. -/
def Before (k : Nat) (P : Nat → Prop) : Prop := ∀ j, j < k → P j
theorem Before.none (P : Nat → Prop) : Before 0 P ↔ True := by simp [Before]
theorem Before.next (k : Nat) (P : Nat → Prop) : Before (k + 1) P ↔ Before k P ∧ P k := by
  constructor
  · intro h; exact ⟨fun j hj => h j (by omega), h k (by omega)⟩
  · intro h j hj; by_cases e : j = k
    · subst e; exact h.2
    · exact h.1 j (by omega)

/-- A string written out in the source is one. -/
theorem IsText.list : IsText (List.toArray l) ↔ ∀ x ∈ l, IsUnit x := by simp [IsText, All]
theorem IsText.ite [Decidable c] {a b : Str} : IsText (if c then a else b) ↔ (c → IsText a) ∧ (¬c → IsText b) := by split <;> simp_all
@[grind =] theorem IsText.nil : IsText #[] ↔ True := by simp [IsText, All]
@[grind =] theorem IsText.cons : IsText (List.toArray (x :: l)) ↔ IsUnit x ∧ IsText l.toArray := by simp [IsText, All]

theorem Maybe.Is.value [Inhabited α] {P : α → Prop} : Maybe.Is n u P (.value x) ↔ P x := by simp [Maybe.Is, Maybe.here, Maybe.val]
theorem Maybe.Is.ite [Decidable c] [Inhabited α] {P : α → Prop} {a b : Maybe α} : Maybe.Is n u P (if c then a else b) ↔ (c → Maybe.Is n u P a) ∧ (¬c → Maybe.Is n u P b) := by split <;> simp_all
theorem All.ite [Decidable c] {a b : Array α} : All P (if c then a else b) ↔ (c → All P a) ∧ (¬c → All P b) := by split <;> simp_all
theorem All.nil {P : α → Prop} : All P #[] ↔ True := by simp [All]
theorem All.cons {P : α → Prop} {x : α} {l : List α} : All P (List.toArray (x :: l)) ↔ P x ∧ All P l.toArray := by simp [All]
theorem OneOf.ite [Decidable c] {a b : α} : OneOf l (if c then a else b) ↔ (c → OneOf l a) ∧ (¬c → OneOf l b) := by split <;> simp_all
theorem IsText.append {a b : Str} : IsText (a ++ b) ↔ IsText a ∧ IsText b := All.append

/-- The parts of `s` between each `by_`, for a separator that is not empty. -/
def splitGo (by_ : Str) : Nat → Str → List Str
  | 0, s => [s]
  | n + 1, s => if position s by_ < 0 then [s] else s.extract 0 (position s by_).toNat :: splitGo by_ n (s.extract ((position s by_).toNat + by_.size) s.size)
def split (s by_ : Str) : Array Str := if by_.size = 0 then s.map fun c => #[c] else (splitGo by_ s.size s).toArray
def joined (l : Array Str) (by_ : Str) : Str := match l.toList with
  | [] => #[]
  | first :: rest => rest.foldl (fun all part => all ++ by_ ++ part) first

theorem IsText.extract (h : IsText s) (i j : Nat) : IsText (s.extract i j) := by
  intro x hx
  obtain ⟨k, hk, rfl⟩ := Array.mem_iff_getElem.mp hx
  rw [Array.getElem_extract]; exact h _ (Array.getElem_mem _)
theorem splitGo_text (h : IsText s) : ∀ x ∈ splitGo by_ n s, IsText x := by
  induction n generalizing s with
  | zero => simp [splitGo, h]
  | succ n ih =>
    unfold splitGo; split
    · simp [h]
    · intro x hx
      rcases List.mem_cons.mp hx with rfl | hx
      · exact h.extract _ _
      · exact ih (h.extract _ _) x hx
theorem split_text (s by_ : Str) (h : IsText s) : All IsText (split s by_) := by
  unfold split; split
  · intro x hx
    obtain ⟨c, hc, rfl⟩ := Array.mem_map.mp hx
    intro y hy
    rw [Array.mem_singleton.mp hy]; exact h c hc
  · intro x hx; exact splitGo_text h x (by simpa using hx)
theorem split_some (s by_ : Str) (h : by_.size ≠ 0) : 0 < (split s by_).size := by
  unfold split; simp only [h, ite_false]
  cases s.size with
  | zero => simp [splitGo]
  | succ n => unfold splitGo; split <;> simp
theorem split_units (s : Str) (by_ : Str) (h : by_.size = 0) : (split s by_).size = s.size := by simp [split, h]
theorem joined_text (l : Array Str) (by_ : Str) (h : All IsText l) (hb : IsText by_) : IsText (joined l by_) := by
  unfold joined
  have g : ∀ (rest : List Str) (first : Str), IsText first → (∀ x ∈ rest, IsText x) → IsText (rest.foldl (fun all part => all ++ by_ ++ part) first) := by
    intro rest
    induction rest with
    | nil => intro first hf _; exact hf
    | cons y ys ih =>
      intro first hf hr
      exact ih _ (All.append.mpr ⟨All.append.mpr ⟨hf, hb⟩, hr y (by simp)⟩) fun x hx => hr x (by simp [hx])
  split
  · intro x hx; simp at hx
  · rename_i first rest e
    have m : ∀ x ∈ first :: rest, IsText x := fun x hx => h x (by rw [← Array.mem_toList_iff, e]; exact hx)
    exact g rest first (m first (by simp)) fun x hx => m x (by simp [hx])
grind_pattern split_text => split s by_, IsText s
grind_pattern split_some => split s by_
grind_pattern split_units => split s by_
grind_pattern joined_text => joined l by_

/-- The whole numbers from `least` to `most`. -/
@[grind] def IsWithin (least most z : Int) : Prop := least ≤ z ∧ z ≤ most

@[grind] def peekAny (a : Array Any) (i : Int) : Any := if 0 ≤ i ∧ i < a.size then a[i.toNat]! else .undefined

/-! ## The proof search -/
open Lean Elab Tactic Meta

/-- What each record of the source says about its fields. -/
register_simp_attr js_is
/-- The long strings of the source, for a proof that needs their letters. -/
register_simp_attr js_text

/-- The tables of the source with too many entries to look at each from the start. -/
register_simp_attr js_table

/-! ## Long strings, each held as one number so that Lean reads it at once -/

def letters : Nat → Nat → List Int
  | 0, _ => []
  | n + 1, code => ((code % 65536 : Nat) : Int) :: letters n (code / 65536)
def codeOf : List Int → Nat
  | [] => 0
  | c :: rest => c.toNat + 65536 * codeOf rest
/-- The string of `size` units whose first unit is the lowest part of `code`. -/
def text (size code : Nat) : Str := (letters size code).toArray
/-- A number that tells most strings apart. -/
def key (s : Str) : Nat := codeOf s.toList % 2305843009213693951

theorem letters_size (n code : Nat) : (letters n code).length = n := by
  induction n generalizing code with
  | zero => rfl
  | succ n ih => simp [letters, ih]
theorem codeOf_letters (n code : Nat) : codeOf (letters n code) = code % 65536 ^ n := by
  induction n generalizing code with
  | zero => simp [letters, codeOf, Nat.mod_one]
  | succ n ih => rw [letters, codeOf, ih, Int.toNat_natCast, Nat.pow_succ', Nat.mod_mul]
theorem text_text (n code : Nat) : IsText (text n code) := by
  intro x hx
  have hx : x ∈ letters n code := by simpa [text] using hx
  induction n generalizing code with
  | zero => simp [letters] at hx
  | succ n ih =>
    rcases List.mem_cons.mp hx with rfl | hx
    · unfold IsUnit; omega
    · exact ih _ (by simpa [text] using hx) hx
/-- All a proof usually needs to know of a long string. -/
theorem text_facts (n code k : Nat) (h : code % 65536 ^ n % 2305843009213693951 = k) :
    IsText (text n code) ∧ (text n code).size = n ∧ key (text n code) = k :=
  ⟨text_text n code, by simp [text, letters_size], by rw [key, text, codeOf_letters]; exact h⟩

/-- The rule for each operation. -/
def ruleFor : Name → Option Name
  | ``add => ``Proven.add | ``sub => ``Proven.sub | ``mul => ``Proven.mul
  | ``idiv => ``Proven.idiv | ``ceil => ``Proven.ceil | ``trunc => ``Proven.trunc | ``rem => ``Proven.rem
  | ``need => ``Proven.need | ``caught => ``Proven.caught | ``throw_ => ``Proven.throw_ | ``unreachable => ``Proven.unreachable | ``call => ``Proven.call
  | ``length => ``Proven.length | ``get => ``Proven.get | ``set => ``Proven.set
  | ``loop => ``Proven.loop | ``loopRet => ``Proven.loopRet | ``whileLoop => ``Proven.whileLoop
  | ``Bind.bind => ``Proven.bind | ``Pure.pure => ``Proven.pure | ``ite => ``Proven.ite
  | _ => none

/-- One step through a run: introduce what the goal shows, or use the rule of its next operation. -/
elab "js_step" : tactic => liftMetaTactic fun g => do
  let target := (← instantiateMVars (← g.getType)).consumeMData.headBeta
  if target.isForall || target.isLet then return [(← g.intro1).2]
  let g ← g.replaceTargetDefEq target
  if target.isAppOfArity ``Proven 4 then
    let run := target.appFn!.appArg!.consumeMData.headBeta
    if let .letE name type value body _ := run then
      if (value.find? (·.isConstOf ``ite)).isSome then
        let proven := fun run => mkApp2 (mkApp2 target.appFn!.appFn!.appFn!.appFn! (target.getArg! 0) (target.getArg! 1)) run target.appArg!
        let u ← getLevel type
        let goal ← withLocalDeclD name type fun x => do
          withLocalDeclD `h (← mkEq x value) fun h => mkForallFVars #[x, h] (proven (body.instantiate1 x))
        let next ← mkFreshExprSyntheticOpaqueMVar goal (← g.getTag)
        let _ := u
        g.assign (mkApp2 next value (← mkEqRefl value))
        return [next.mvarId!]
    if run.isLet then return [← g.replaceTargetDefEq (mkApp2 (mkApp2 target.appFn!.appFn!.appFn!.appFn! (target.getArg! 0) (target.getArg! 1)) (run.letBody!.instantiate1 run.letValue!) target.appArg!)]
    if let some rule := run.getAppFn.constName?.bind ruleFor then
      return ← g.apply (← mkConstWithFreshMVarLevels rule)
    let run' ← whnfCore run
    if run' != run then
      return [← g.replaceTargetDefEq (mkApp2 (mkApp2 target.appFn!.appFn!.appFn!.appFn! (target.getArg! 0) (target.getArg! 1)) run' target.appArg!)]
    if let .const name _ := run.getAppFn then
      if (`Source).isPrefixOf name then
        if let .some run' ← delta? run then
          return [← g.replaceTargetDefEq (mkApp2 (mkApp2 target.appFn!.appFn!.appFn!.appFn! (target.getArg! 0) (target.getArg! 1)) run'.headBeta target.appArg!)]
  if target.isAppOfArity ``And 2 then return ← g.apply (mkConst ``And.intro)
  if let mkApp3 (.const ``At _) kind place claim := target then
    let claim ← instantiateMVars claim.headBeta
    if let some (left, right) := claim.and? then
      if left.isAppOf ``Fact then
        let g ← g.replaceTargetDefEq (mkAnd (mkApp3 (mkConst ``At) kind place left) (mkApp3 (mkConst ``At) kind place right))
        return ← g.apply (mkConst ``And.intro)
    if let mkApp2 (.const ``Fact _) own claim := claim then
      return [← g.replaceTargetDefEq (mkApp3 (mkConst ``At) kind own claim)]
  let target' ← Core.betaReduce target
  let simple ← whnfCore target'
  if simple == target then throwError "no step"
  return [← g.replaceTargetDefEq simple]

theorem mul_exact (A B : Int) (a b : Int) (ha : -A ≤ a ∧ a ≤ A) (hb : -B ≤ b ∧ b ≤ B) (h : A * B ≤ 9007199254740991) : IsInt (a * b) := by
  have h1 : (a * b).natAbs ≤ A.toNat * B.toNat := by rw [Int.natAbs_mul]; exact Nat.mul_le_mul (by omega) (by omega)
  have h2 : ((A.toNat * B.toNat : Nat) : Int) = A * B := by rw [Int.natCast_mul]; congr 1 <;> omega
  unfold IsInt; omega

/-- How large and how small a product can be, from the ranges its sides are declared with. -/
theorem within_mul (a b l h m n : Int) (ha : IsWithin l h a) (hb : IsWithin m n b) :
    (0 ≤ l → 0 ≤ m → l * m ≤ a * b ∧ a * b ≤ h * n) ∧ (l ≤ 0 → 0 ≤ h → 0 ≤ m → l * n ≤ a * b ∧ a * b ≤ h * n)
      ∧ (0 ≤ l → m ≤ 0 → 0 ≤ n → h * m ≤ a * b ∧ a * b ≤ h * n) := by
  unfold IsWithin at ha hb
  refine ⟨fun hl hm => ⟨Int.mul_le_mul ha.1 hb.1 hm (by omega), Int.mul_le_mul ha.2 hb.2 (by omega) (by omega)⟩, fun hl hh hm => ⟨?_, Int.mul_le_mul ha.2 hb.2 (by omega) (by omega)⟩, fun hl hm hn => ⟨?_, ?_⟩⟩
  · have h1 : l * n ≤ l * b := Int.mul_le_mul_of_nonpos_left hl hb.2
    have h2 : l * b ≤ a * b := Int.mul_le_mul_of_nonneg_right ha.1 (by omega)
    omega
  · have h1 : h * m ≤ a * m := Int.mul_le_mul_of_nonpos_right ha.2 hm
    have h2 : a * m ≤ a * b := Int.mul_le_mul_of_nonneg_left hb.1 (by omega)
    omega
  · have h1 : a * b ≤ a * n := Int.mul_le_mul_of_nonneg_left hb.2 (by omega)
    have h2 : a * n ≤ h * n := Int.mul_le_mul_of_nonneg_right ha.2 hn
    omega
grind_pattern within_mul => a * b, IsWithin l h a, IsWithin m n b

theorem mul_gap (a b c : Int) (hc : 0 ≤ c) :
    (a ≤ b → a * c ≤ b * c) ∧ (b ≤ a → b * c ≤ a * c) ∧ (a + 1 ≤ b → a * c + c ≤ b * c) ∧ (b + 1 ≤ a → b * c + c ≤ a * c) := by
  have one : ∀ x : Int, (x + 1) * c = x * c + c := fun x => by rw [Int.add_mul, Int.one_mul]
  refine ⟨fun h => Int.mul_le_mul_of_nonneg_right h hc, fun h => Int.mul_le_mul_of_nonneg_right h hc, fun h => ?_, fun h => ?_⟩
  · rw [← one]; exact Int.mul_le_mul_of_nonneg_right h hc
  · rw [← one]; exact Int.mul_le_mul_of_nonneg_right h hc
/-- How two products with one side in common stand to each other, for a proof about pages, rows and steps. -/
theorem products (a b c : Int) (hc : 0 ≤ c) :
    (a ≤ b → a * c ≤ c * b) ∧ (b ≤ a → c * b ≤ a * c) ∧ (a + 1 ≤ b → a * c + c ≤ c * b) ∧ (b + 1 ≤ a → c * b + c ≤ a * c)
      ∧ (a + b ≤ 0 → a * c + c * b ≤ 0) ∧ (0 ≤ a + b → 0 ≤ a * c + c * b) ∧ (a + b + 1 ≤ 0 → a * c + c * b + c ≤ 0) ∧ (1 ≤ a + b → c ≤ a * c + c * b) := by
  rw [Int.mul_comm c b]
  have g := mul_gap a b c hc
  have n := mul_gap a (-b) c hc
  rw [Int.neg_mul] at n
  refine ⟨g.1, g.2.1, g.2.2.1, g.2.2.2, fun h => ?_, fun h => ?_, fun h => ?_, fun h => ?_⟩
  · have := n.1 (by omega); omega
  · have := n.2.1 (by omega); omega
  · have := n.2.2.1 (by omega); omega
  · have := n.2.2.2 (by omega); omega

theorem products' (a b c : Int) (hc : 0 ≤ c) :
    (a ≤ b → c * a ≤ c * b) ∧ (b ≤ a → c * b ≤ c * a) ∧ (a + 1 ≤ b → c * a + c ≤ c * b) ∧ (b + 1 ≤ a → c * b + c ≤ c * a) := by
  rw [Int.mul_comm c a, Int.mul_comm c b]; exact mul_gap a b c hc
namespace Products
scoped grind_pattern mul_gap => a * c, b * c
scoped grind_pattern products => a * c, c * b
scoped grind_pattern products' => c * a, c * b
end Products

/-- Proves that a product is exact from how large its two sides can be. -/
macro "js_mul" : tactic => `(tactic| first
  | exact mul_exact 94906265 94906265 _ _ (by grind) (by grind) (by decide)
  | exact mul_exact 4294967296 2097151 _ _ (by grind) (by grind) (by decide)
  | exact mul_exact 2097151 4294967296 _ _ (by grind) (by grind) (by decide)
  | exact mul_exact 8796093022207 1024 _ _ (by grind) (by grind) (by decide)
  | exact mul_exact 1024 8796093022207 _ _ (by grind) (by grind) (by decide)
  | open Products in grind)

/-- Splits a goal's facts about loops and strings into plain ones. -/
macro "js_tables" : tactic => `(tactic| simp only [js_table] at *)
macro "js_letters" : tactic => `(tactic| simp only [js_text, text, letters, Nat.reduceMod, Nat.reduceDiv, Nat.cast_ofNat] at *)
macro "js_tidy" : tactic => `(tactic| simp only [js_is, Before.none, Before.next, Maybe.Is.value, Maybe.Is.ite, All.ite, All.append, All.cons, All.nil, OneOf.ite, IsText.ite, IsText.append, IsText.cons, IsText.nil, IsUnit, Int.reduceLE, Int.reduceLT, and_true, true_and])

/-- Close every goal, or report the place it comes from and leave a gap that the axiom check sees. -/
elab "js_close" : tactic => do
  for g in ← getUnsolvedGoals do
    let target ← instantiateMVars (← g.getType)
    let place := match target.consumeMData.getAppFnArgs with
      | (``At, #[kind, n, _]) => s!"{kind.constName!.getString!} {(n.nat?.orElse fun _ => n.rawNatLit?).getD 0}"
      | _ => "other 0"
    setGoals [g]
    let saved ← saveState
    let attempt (tactic : TSyntax `tactic) : TacticM Bool :=
      tryCatchRuntimeEx (do withCurrHeartbeats (withoutRecover (Term.withoutErrToSorry (evalTactic tactic))); return true) fun _ => do saved.restore; return false
    let easy ← attempt (← `(tactic| (try dsimp only [At]) <;> (try js_tidy) <;> grind))
    let facts ← (← g.getDecl).lctx.foldlM (init := #[]) fun all d => return all.push (← instantiateMVars d.type)
    let settled ← if easy then pure true else
      if facts.any fun fact => fact.isAppOfArity ``Eq 3 && fact.appFn!.appArg!.isFVar then
        attempt (← `(tactic| (subst_vars; try dsimp only [At]) <;> (try js_tidy) <;> grind))
      else pure false
    let closed ← if settled then pure true else
      if ← attempt (← `(tactic| js_tables <;> (try dsimp only [At]) <;> (try js_tidy) <;> grind)) then pure true else
      if ← attempt (← `(tactic| (try js_tables) <;> js_letters <;> (try dsimp only [At]) <;> (try js_tidy) <;> grind)) then pure true else
      if facts.any fun fact => (fact.find? (·.isConstOf ``Before)).isSome then
        attempt (← `(tactic| (try dsimp only [At]) <;> (try js_tidy) <;> grind [Before]))
      else if (target.find? (·.isConstOf ``HMul.hMul)).isSome then attempt (← `(tactic| (try dsimp only [At]) <;> js_mul))
      else pure false
    unless closed do
      saved.restore
      logError m!"unproven {(← Term.getDeclName?).getD .anonymous} {place}\n{g}"
      g.admit
  setGoals []

macro "js_prove" : tactic => `(tactic| ((repeat' js_step); js_close))

end Js
