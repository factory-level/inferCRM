import {
	contactGroupCreateInput,
	contactGroupIdInput,
	contactGroupListOutput,
	contactGroupOutput,
	contactGroupRemoveOutput,
	contactGroupUpdateInput,
} from "@crm/validation/customer-contacts";
import { Inject } from "@nestjs/common";
import { Input, Mutation, Query, Router, UseMiddlewares } from "nestjs-trpc";
import type { z } from "zod";
import { AuthMiddleware } from "../trpc/middlewares/auth.middleware";
import { restMeta } from "../trpc/openapi";
import { CustomerContactsService } from "./customer-contacts.service";

@Router({ alias: "contactGroups" })
@UseMiddlewares(AuthMiddleware)
export class ContactGroupsRouter {
	constructor(
		@Inject(CustomerContactsService)
		private readonly contacts: CustomerContactsService,
	) {}

	@Query({
		output: contactGroupListOutput,
		meta: restMeta("GET", "/contact-groups", ["Contact groups"]),
	})
	async list() {
		return this.contacts.groups();
	}

	@Mutation({
		input: contactGroupCreateInput,
		output: contactGroupOutput,
		meta: restMeta("POST", "/contact-groups", ["Contact groups"]),
	})
	async create(@Input() input: z.infer<typeof contactGroupCreateInput>) {
		return this.contacts.createGroup(input);
	}

	@Mutation({
		input: contactGroupUpdateInput,
		output: contactGroupOutput,
		meta: restMeta("PATCH", "/contact-groups/{id}", ["Contact groups"]),
	})
	async update(@Input() input: z.infer<typeof contactGroupUpdateInput>) {
		return this.contacts.updateGroup(input);
	}

	@Mutation({
		input: contactGroupIdInput,
		output: contactGroupRemoveOutput,
		meta: restMeta("DELETE", "/contact-groups/{id}", ["Contact groups"]),
	})
	async remove(@Input("id") id: string) {
		return this.contacts.removeGroup(id);
	}
}
