; zdata.asm - the interpreter's variables, constants and small tables

; ---- Z-machine state
PCZ:    WORD 000000000000   ; program counter (hex)
IPC:    WORD 000000000000   ; start of the current instruction
FPA:    DEC  0              ; IAS address of the current frame word
SPA:    DEC  0              ; IAS address of the next free stack word
RSEED:  WORD 000000001234   ; random number seed
PCW:    WORD 000000000000   ; fast instruction fetch: the rest of the word in hand,
PCC:    DEC  0              ; how many bytes are left in it (0: load the next word),
PCVAL:  DEC  0              ; 1 if PCWA follows on from PCZ,
PCPG:   WORD 00000000FFFF   ; the page and frame,
PCF:    DEC  0
PCWA:   DEC  0              ; the IAS word and byte
FWHI:   WORD 000000000000
; ---- decoding
OPH:    WORD 000000000000   ; the opcode: top digit
TB:     WORD 000000000000
NUM:    WORD 000000000000   ; and low digit
NOPS:   DEC  0
OPV:
OP1:    WORD 000000000000
OP2:    WORD 000000000000
OP3:    WORD 000000000000
OP4:    WORD 000000000000
; ---- working values
VN:     WORD 000000000000
LA:     DEC  0
RV:     WORD 000000000000
COND:   DEC  0              ; branch condition: 0 = true, 80 (hex) = false
BB:     WORD 000000000000
BOFF:   WORD 000000000000
SVN:    WORD 000000000000
HT:     WORD 000000000000
HT2:    WORD 000000000000
NLOC:   DEC  0
I:      DEC  0
SXA:    WORD 000000000000
SXB:    WORD 000000000000
ON:     WORD 000000000000
OA:     WORD 000000000000
AMASK:  WORD 000000000000
PA:     WORD 000000000000
PLEN:   DEC  0
MY:     WORD 000000000000
MD:     WORD 000000000000
SIX:    DEC  0
DW:     WORD 000000000000
SLEN:   WORD 000000000000
PRA:    WORD 000000000000
SI:     DEC  0
SJ:     DEC  0
SSTEP:  DEC  0
STBASE: DEC  0
STN:    DEC  0
SSH:    DEC  0
SKEY:   WORD 000000000000
CUROVL: DEC  0
PCH:    WORD 000000000000
TOFF:   DEC  0
; ---- return links
; ---- constants
K100:   DEC  100
K2000:  DEC  2000
K5000:  DEC  5000
K1FH:   WORD 00000000001F
K2DH:   WORD 00000000002D
K30H:   WORD 000000000030
K3FH:   WORD 00000000003F
K2000H: WORD 000000002000
K4000H: WORD 000000004000
K7FFFH: WORD 000000007FFF
K8000H: WORD 000000008000
; ---- small tables, looked up by a digit with function 28
BITMASK:                    ; attribute bit within its byte (also literals)
K80H:   WORD 000000000080
K40:
K40H:   WORD 000000000040
K20:
K20H:   WORD 000000000020
K10:
K10H:   WORD 000000000010
        WORD 000000000008
        WORD 000000000004
        WORD 000000000002
        WORD 000000000001
        TALIGN 15
PLENT:                      ; property length from the size byte's top digit (also literals)
K1:     DEC  1
        DEC  1
K2:     DEC  2
        DEC  2
K3:     DEC  3
        DEC  3
K4:     DEC  4
        DEC  4
K5:     DEC  5
        DEC  5
K6:     DEC  6
        DEC  6
K7:     DEC  7
        DEC  7
K8:     DEC  8
        DEC  8
KC0:
KC0H:   WORD 0000000000C0
