import type { Library } from 'react-native-legal'

import thirdParty from '../assets/licenses/thirdParty.json'
import { includeBundledNotices } from '../screens/LicensesScreen/notices'

const yearClassUrl = 'https://github.com/facebook/device-year-class/blob/master/LICENSE'

test('fills missing notices by source URL without replacing existing notices', () => {
    const libraries: Library[] = [
        {
            id: 'test',
            name: 'Test',
            licenses: [
                { name: 'BSD License', url: yearClassUrl, licenseContent: '' },
                { name: 'BSD License', url: yearClassUrl, licenseContent: 'Existing notice' },
                { name: 'BSD License', url: 'https://example.com/license', licenseContent: '' },
            ],
        },
    ]
    const result = includeBundledNotices(libraries)
    expect(result[0].licenses[0].name).toBe('BSD-3-Clause')
    expect(result[0].licenses[0].licenseContent).toContain('Facebook')
    expect(result[0].licenses[1].licenseContent).toBe('Existing notice')
    expect(result[0].licenses[2].licenseContent).toBe('')
    expect(libraries[0].licenses[0].licenseContent).toBe('')
})

test('bundled notices have unique identifiers and nonempty license text', () => {
    expect(new Set(thirdParty.libraries.map((library) => library.id)).size).toBe(
        thirdParty.libraries.length
    )
    for (const library of thirdParty.libraries) {
        expect(library.licenses.length).toBeGreaterThan(0)
        for (const license of library.licenses) {
            expect(license.licenseContent.trim().length).toBeGreaterThan(0)
        }
    }
})
