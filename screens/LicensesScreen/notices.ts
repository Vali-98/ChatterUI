import type { Library, License } from 'react-native-legal'

import thirdParty from '@assets/licenses/thirdParty.json'

const overrides: Record<string, License> = thirdParty.overrides

export function includeBundledNotices(libraries: Library[]): Library[] {
    return [
        ...libraries.map((library) => ({
            ...library,
            licenses: library.licenses.map((license) => {
                const replacement = license.url ? overrides[license.url] : undefined
                if (license.licenseContent?.trim() || !replacement) return license
                return { ...license, ...replacement }
            }),
        })),
        ...thirdParty.libraries,
    ]
}
