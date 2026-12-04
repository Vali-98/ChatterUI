import type { instructs } from '@db/schema'

// The SQLite table is retained only as an input for older installations/backups.
export type LegacyInstruct = typeof instructs.$inferSelect
export type InstructType = Omit<
    LegacyInstruct,
    | 'id'
    | 'macro'
    | 'names_force_groups'
    | 'activation_regex'
    | 'user_alignment_message'
    | 'use_common_stop'
    | 'system_prompt_format'
    | 'stop_sequence'
> & { id?: number; prompt_format: string; stop_sequence: string[] }

export type InstructTokenCache = {
    characterName: string
    userName: string
    system_prompt_length: number
    system_prefix_length: number
    system_suffix_length: number
    input_prefix_length: number
    input_suffix_length: number
    output_prefix_length: number
    last_output_prefix_length: number
    output_suffix_length: number
}
