"use client";

import { createContext, useContext } from "react";

export const IntegratedWorkspace = createContext(false);

export function useIntegratedWorkspace() {
	return useContext(IntegratedWorkspace);
}
