package com.hopetohelp.calc

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LinksTest {
    @Test fun holdsOnlyThePackagedPage() {
        assertTrue(Links.isAppPage(Links.APP_URL))
        assertTrue(Links.isAppPage("https://appassets.androidplatform.net/assets/index.html#hist"))
        assertFalse(Links.isAppPage("https://appassets.androidplatform.net/assets/other.html"))
        assertFalse(Links.isAppPage("https://calc.hopetohelp.net/"))
    }

    @Test fun opensOnlyTheSiteAndItsContactAddress() {
        assertTrue(Links.isExternalAllowed("https://calc.hopetohelp.net/install"))
        assertTrue(Links.isExternalAllowed("mailto:hopetohelp.il@gmail.com"))
        assertFalse(Links.isExternalAllowed("http://calc.hopetohelp.net/"))
        assertFalse(Links.isExternalAllowed("https://calc.hopetohelp.net.evil.example/"))
        assertFalse(Links.isExternalAllowed("https://user@calc.hopetohelp.net/"))
        assertFalse(Links.isExternalAllowed("https://shillerdata.com/"))
        assertFalse(Links.isExternalAllowed("not a url"))
    }

    @Test fun readsTheCatalog() {
        assertEquals(Release(3, "1.2.0", 23), Release.parse("""{"versionCode":3,"versionName":"1.2.0","minSdk":23}"""))
        assertNull(Release.parse("""{"versionCode":0,"versionName":"1.2.0","minSdk":23}"""))
        assertNull(Release.parse("""{"versionCode":3,"versionName":"latest","minSdk":23}"""))
        assertNull(Release.parse("nope"))
    }
}
