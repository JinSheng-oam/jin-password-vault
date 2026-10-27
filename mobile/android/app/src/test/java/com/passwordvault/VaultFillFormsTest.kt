package com.passwordvault

import org.junit.Assert.*
import org.junit.Test

class VaultFillFormsTest {
  @Test fun acceptsOnlyLegacyOrExplicitLoginTypes() {
    assertTrue(VaultFillMatching.isLoginType(false, ""))
    assertTrue(VaultFillMatching.isLoginType(true, "login"))
    for (type in listOf("", "card", "note", "future", "null")) assertFalse(VaultFillMatching.isLoginType(true, type))
  }
  private fun field(index: Int, hints: List<String>, input: Int = 1, focused: Boolean = false) = VaultFillForms.Field(index, hints, input, "", focused)
  @Test fun detectsHintedLoginAndPasswordOnly() {
    assertEquals(VaultFillForms.Target(1, 0), VaultFillForms.select(listOf(field(0, listOf("username"), focused = true), field(1, listOf("password")))))
    assertEquals(VaultFillForms.Target(0, null), VaultFillForms.select(listOf(field(0, emptyList(), input = 129, focused = true))))
    assertEquals(VaultFillForms.Target(0, null), VaultFillForms.select(listOf(field(0, emptyList(), input = 225, focused = true))))
  }
  @Test fun refusesSignupAmbiguousAndUnfocusedForms() {
    assertNull(VaultFillForms.select(listOf(field(0, listOf("newPassword"), focused = true))))
    assertNull(VaultFillForms.select(listOf(field(0, listOf("password"), focused = true), field(1, listOf("password")))))
    assertNull(VaultFillForms.select(listOf(field(0, listOf("password"), focused = true), field(1, listOf("username")), field(2, listOf("emailAddress")))))
    assertNull(VaultFillForms.select(listOf(field(0, listOf("password")))))
  }
}
